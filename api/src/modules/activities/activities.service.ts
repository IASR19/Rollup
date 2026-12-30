import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { Permission, roleHas, seesAll } from '../../common/auth/permissions';
import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
  UnauthorizedOperationException,
} from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { withTransaction } from '../../shared/helpers/transaction';
import { AiReviewsService } from '../ai-reviews/ai-reviews.service';
import { AuditService } from '../audit/audit.service';
import {
  BoardColumnRules,
  canPut,
  canTake,
  canView,
  missingRequirement,
  readFields,
} from '../board/board.rules';
import { BoardService } from '../board/board.service';
import { CatalogService } from '../catalog/catalog.service';
import { FileKind } from '../files/entities/stored-file.entity';
import { FilesService } from '../files/files.service';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import {
  ACTION_LABEL,
  ActivityState,
  Actor,
  AiReviewStatus,
  availableActions,
  availableMoves,
  awaitsClient,
  awaitsClientMessage,
  BOARD_LABEL,
  DependencyTriggerValue,
  evaluateTransition,
  FLOW_EDITABLE_STATES,
  FlowStatus,
  movePath,
  OPEN_STATES,
  PAUSABLE_STATES,
  revisionLabel,
  STATE_LABEL,
  TransitionAction,
  TransitionContext,
} from '../pipeline/pipeline.rules';
import { confidentialText, searchTerms } from '../pmo/pmo.rules';
import { PipelineSyncService } from '../projects/pipeline-sync.service';
import { ReviewsService } from '../reviews/reviews.service';
import { escapeLike } from '../sites/sites.service';
import {
  businessDaysBetweenSql,
  dueDateSql,
  localDateSql,
  OPEN_STATES_SQL,
  overdueSql,
  predecessorLateralSql,
  pushDateSql,
  waitAnchorSql,
} from './activity.sql';
import { ActivityCommentsService } from './activity-comments.service';
import { ActivityPendencyService } from './activity-pendency.service';
import { ActivityPlanningService } from './activity-planning.service';
import { TrailEvent, trailOf, TrailRound } from './activity-trail';
import {
  ActivityListQuery,
  AddCommentDto,
  AssignActivitiesDto,
  BOARD_LIMIT,
  DeleteActivitiesDto,
  ForecastDto,
  MoveActivityDto,
  OpenPendencyDto,
  PlanDatesDto,
  ResolvePendencyDto,
  SetColumnDto,
  TransitionDto,
  UpdateActivityDto,
} from './dto/activity.dto';

interface CardRow {
  id: string;
  site_id: string;
  site_code: string;
  client_code: string;
  site_name: string | null;
  uf: string;
  city: string | null;
  /** From the linked PMO sheet row (null: site not pulled from the PMO). */
  site_kind: string | null;
  site_coverage: string | null;
  project_id: string;
  project_name: string;
  nickname: string;
  confidential: boolean;
  client_name: string;
  dependency_trigger: DependencyTriggerValue;
  project_deliverable_id: string;
  deliverable_type_id: string;
  code: string;
  deliverable_name: string;
  state: ActivityState;
  revision: number;
  rework_source: string | null;
  partner_id: string | null;
  partner_name: string | null;
  planned_date: string | null;
  replanned_date: string | null;
  sla_due_date: string | null;
  due_date: string | null;
  forecast_date: string | null;
  actual_date: string | null;
  available_at: Date | null;
  started_at: Date | null;
  last_delivered_at: Date | null;
  overdue: boolean;
  package_ready: boolean;
  prev_state: ActivityState | null;
  prev_name: string | null;
  /**
   * Next steps of the site still to be done that wait for this one, in pipeline order (skips not
   * applicable and done before Rollup): more than one when they run in parallel (PPI and BOQ).
   */
  next_steps: NextStepRow[] | null;
  has_submission: boolean;
  delivery_released_at: Date | null;
  delivery_release_source: 'AUTO' | 'MANUAL' | null;
  first_delivered_at: Date | null;
  ai_review_required: boolean;
  ai_review_status: AiReviewStatus | null;
  ai_review_error_code: string | null;
  ai_review_stale: boolean;
  /** Left when asking for the pre-review, waiting for the delivery (this executor's request only). */
  ai_review_delivery_note: string | null;
  /** Created column of the board; counts only while it hangs from `state` (see columnOf). */
  board_column_id: string | null;
  /** The open pendency that stopped the task (state PENDING). */
  pendency_title: string | null;
  pendency_since: Date | null;
  pendency_state: ActivityState | null;
  /** The due date if the pendency were solved today. */
  pendency_due: string | null;
}

/** One of the next steps of a card (JSON from the card query). */
interface NextStepRow {
  id: string;
  state: ActivityState;
  name: string;
  partnerId: string | null;
  partnerName: string | null;
}

/** Next steps someone still has to do (one already delivered in parallel work is left out). */
const openNextSteps = (r: Pick<CardRow, 'next_steps'>) =>
  (r.next_steps ?? []).filter((n) => OPEN_STATES.includes(n.state));

/** One step of the site, for the timeline of the task page. */
interface PipelineRow {
  id: string;
  state: ActivityState;
  code: string;
  name: string;
  partner_name: string | null;
  started_at: Date | null;
  last_delivered_at: Date | null;
  approved_at: Date | null;
  sent_at: Date | null;
  client_approved_at: Date | null;
}

interface EventRow {
  id: string;
  kind: string;
  from_state: string | null;
  to_state: string | null;
  revision: number;
  action: string | null;
  reason: string | null;
  data: Record<string, unknown> | null;
  created_at: Date;
  user_name: string | null;
  user_role: string | null;
  category: string | null;
}

const CARD_SELECT = (todayParam: string) => `
  SELECT a.id, a.site_id, s.site_code, s.client_code, s.name AS site_name, s.uf, s.city,
         pmo.kind AS site_kind, pmo.coverage AS site_coverage,
         a.project_id, pr.name AS project_name, pr.nickname, pr.confidential, pr.client_name, pr.dependency_trigger::text AS dependency_trigger,
         a.project_deliverable_id, a.deliverable_type_id, dt.code, dt.name AS deliverable_name,
         a.state, a.revision, a.rework_source, a.partner_id, pa.name AS partner_name,
         to_char(a.planned_date, 'YYYY-MM-DD') AS planned_date,
         to_char(a.replanned_date, 'YYYY-MM-DD') AS replanned_date,
         to_char(a.sla_due_date, 'YYYY-MM-DD') AS sla_due_date,
         to_char(${dueDateSql()}, 'YYYY-MM-DD') AS due_date,
         to_char(a.forecast_date, 'YYYY-MM-DD') AS forecast_date,
         to_char(a.actual_date, 'YYYY-MM-DD') AS actual_date,
         a.available_at, a.started_at, a.last_delivered_at, a.first_delivered_at,
         a.delivery_released_at, a.delivery_release_source,
         COALESCE(${overdueSql(todayParam)}, false) AS overdue,
         s.input_package_ready_at IS NOT NULL AS package_ready,
         prev.state AS prev_state, prev.name AS prev_name,
         nxt.steps AS next_steps,
         EXISTS (SELECT 1 FROM files f WHERE f.activity_id = a.id AND f.revision = a.revision AND f.kind = 'SUBMISSION'
                   AND f.status = 'READY' AND f.deleted_at IS NULL) AS has_submission,
         ${AiReviewsService.isRequiredSql} AS ai_review_required,
         ar.status::text AS ai_review_status, ar.error_code AS ai_review_error_code,
         COALESCE(${AiReviewsService.staleSql}, false) AS ai_review_stale,
         CASE WHEN ar.partner_id = a.partner_id THEN ar.delivery_note END AS ai_review_delivery_note,
         a.board_column_id,
         pend.title AS pendency_title, pend.created_at AS pendency_since, pend.paused_state AS pendency_state,
         CASE WHEN pend.id IS NOT NULL
              THEN to_char(${pushDateSql(dueDateSql(), 'pend.days')}, 'YYYY-MM-DD') END AS pendency_due
    FROM activities a
    JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
    JOIN projects pr ON pr.id = a.project_id
    JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
    JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
    LEFT JOIN partners pa ON pa.id = a.partner_id
    LEFT JOIN ai_reviews ar ON ar.activity_id = a.id
    -- The step this one waits for (the previous one, or the one before its parallel group).
    LEFT JOIN LATERAL (${predecessorLateralSql('a', 'pd')}) prev ON true
    -- The next open steps that wait for this one (all of a parallel group; a step in parallel with
    -- this one does not: it waits for the same earlier step). Steps done before Rollup in between
    -- are skipped.
    LEFT JOIN LATERAL (
      SELECT json_agg(json_build_object('id', a3.id, 'state', a3.state, 'name', dt3.name,
                                        'partnerId', a3.partner_id, 'partnerName', pa3.name)
                      ORDER BY pd3.position) AS steps
        FROM activities a3
        JOIN project_deliverables pd3 ON pd3.id = a3.project_deliverable_id
        JOIN deliverable_types dt3 ON dt3.id = a3.deliverable_type_id
        LEFT JOIN partners pa3 ON pa3.id = a3.partner_id
       WHERE a3.site_id = a.site_id AND a3.deleted_at IS NULL AND pd3.position > pd.position
         AND a3.state NOT IN ('NOT_APPLICABLE','PRE_COMPLETED')
         AND ${waitAnchorSql('pd3')} > pd.position
         AND NOT EXISTS (
           SELECT 1 FROM activities a4 JOIN project_deliverables pd4 ON pd4.id = a4.project_deliverable_id
            WHERE a4.site_id = a.site_id AND a4.deleted_at IS NULL
              AND a4.state NOT IN ('NOT_APPLICABLE','PRE_COMPLETED')
              AND pd4.position > pd.position AND pd4.position < ${waitAnchorSql('pd3')})) nxt ON true
    LEFT JOIN LATERAL (
      -- SN/AS and coverage (Outdoor, Indoor…) of the PMO sheet row the site came from.
      SELECT ps.kind, ps.scope->>'coverage' AS coverage FROM pmo_site_links l
        JOIN pmo_sites ps ON ps.id = l.pmo_site_id AND ps.deleted_at IS NULL
       WHERE l.site_id = a.site_id AND l.deleted_at IS NULL
       ORDER BY l.synced_at DESC LIMIT 1) pmo ON true
    LEFT JOIN LATERAL (
      SELECT i.id, i.title, i.created_at, i.paused_state,
             ${businessDaysBetweenSql(localDateSql('i.created_at'), localDateSql('now()'))} AS days
        FROM issues i
       WHERE a.state = 'PENDING' AND i.activity_id = a.id AND i.paused_state IS NOT NULL
         AND i.status = 'OPEN' AND i.deleted_at IS NULL
       LIMIT 1) pend ON true`;

/** `data` of a STATE event: the new revision of a rework, the origin of a system action, the delivery's note. */
function eventData(
  newRevision: number | null,
  source: string | undefined,
  note: string | null | undefined,
) {
  const data = {
    ...(newRevision !== null && { newRevision }),
    ...(source && { source }),
    ...(note && { note }),
  };
  return Object.keys(data).length ? data : null;
}

/** Who is acting, for the pipeline rules. */
export function actorOf(user: ClsUser): Actor {
  return {
    isAdmin: user.role === UserRole.ADMIN,
    canReview: roleHas(user.role, Permission.REVIEW_DECIDE),
    partnerId: user.role === UserRole.PARTNER ? user.partnerId : null,
  };
}

function contextOf(r: CardRow): TransitionContext {
  return {
    state: r.state,
    deliverableName: r.deliverable_name,
    partnerId: r.partner_id,
    inputPackageReady: r.package_ready,
    predecessor: r.prev_state
      ? { name: r.prev_name ?? 'o documento anterior', state: r.prev_state }
      : null,
    dependencyTrigger: r.dependency_trigger,
    hasSubmissionForRevision: r.has_submission,
    deliveryReleased: r.delivery_released_at !== null,
    aiReviewRequired: r.ai_review_required,
    aiReviewStatus: r.ai_review_status,
    aiReviewErrorCode: r.ai_review_error_code,
    aiReviewStale: r.ai_review_stale,
  };
}

/** The created column the card is in: it must still hang from the card's state. */
function columnOf(r: CardRow, columns: BoardColumnRules[]): BoardColumnRules | null {
  if (!r.board_column_id) return null;
  return columns.find((c) => c.id === r.board_column_id && c.baseState === r.state) ?? null;
}

@Injectable()
export class ActivitiesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly sync: PipelineSyncService,
    private readonly planning: ActivityPlanningService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly reviews: ReviewsService,
    private readonly notifications: NotificationsService,
    private readonly aiReviews: AiReviewsService,
    private readonly boards: BoardService,
    private readonly pendencies: ActivityPendencyService,
    private readonly discussion: ActivityCommentsService,
  ) {}

  /** A card as the given user may see it (partners: nickname of confidential projects, no client). */
  private card(r: CardRow, user: ClsUser, columns: BoardColumnRules[]) {
    const partnerView = user.role === UserRole.PARTNER;
    const hidden = partnerView && r.confidential;
    const column = columnOf(r, columns);
    const locked = column !== null && !canTake(column, user);
    const owns = partnerView && r.partner_id !== null && r.partner_id === user.partnerId;
    return {
      id: r.id,
      site: {
        id: r.site_id,
        siteCode: r.site_code,
        clientCode: r.client_code,
        name: r.site_name,
        uf: r.uf,
        city: r.city,
        kind: r.site_kind,
        coverage: r.site_coverage,
      },
      project: {
        id: r.project_id,
        name: hidden ? r.nickname : r.project_name,
        confidential: r.confidential,
      },
      projectDeliverableId: r.project_deliverable_id,
      deliverable: { typeId: r.deliverable_type_id, code: r.code, name: r.deliverable_name },
      state: r.state,
      stateLabel: STATE_LABEL[r.state],
      revision: r.revision,
      reworkSource: r.rework_source,
      partner: r.partner_id ? { id: r.partner_id, name: r.partner_name } : null,
      plannedDate: r.planned_date,
      replannedDate: r.replanned_date,
      slaDueDate: r.sla_due_date,
      dueDate: r.due_date,
      forecastDate: r.forecast_date,
      actualDate: r.actual_date,
      availableAt: r.available_at,
      startedAt: r.started_at,
      lastDeliveredAt: r.last_delivered_at,
      overdue: r.overdue,
      packageReady: r.package_ready,
      hasSubmission: r.has_submission,
      deliveryReleased: r.delivery_released_at !== null,
      deliveryReleasedAt: r.delivery_released_at,
      deliveryReleaseSource: r.delivery_release_source,
      /** The step this one waits for while the delivery is not released. */
      blockedBy: r.delivery_released_at === null ? r.prev_name : null,
      /** Only the client's approval of `blockedBy` releases this step (no early start, no release by hand). */
      awaitsClient: awaitsClient(contextOf(r)),
      /** Admin: the open steps that come next on the site, to tell (or choose) who does each. */
      nextSteps:
        user.role === UserRole.ADMIN
          ? openNextSteps(r).map((n) => ({
              id: n.id,
              name: n.name,
              partner: n.partnerId ? { id: n.partnerId, name: n.partnerName } : null,
            }))
          : [],
      // In a created column, only whoever may take cards out of it moves the task on.
      actions: locked ? [] : availableActions(contextOf(r), actorOf(user)),
      /** Columns an admin may move the card to in the executor's place (board). */
      moves: locked ? [] : availableMoves(contextOf(r), actorOf(user)),
      /** Created column it is in, when the user may see that column. */
      column: column && canView(column, user) ? { id: column.id, title: column.title } : null,
      columnLocked: locked,
      /** Columns the user may put it in without changing its step (its step's own column = out). */
      columnTargets: locked
        ? []
        : [
            ...(column ? [r.state as string] : []),
            ...columns
              .filter(
                (c) =>
                  c.projectId === r.project_id &&
                  c.baseState === r.state &&
                  c.id !== column?.id &&
                  canPut(c, user),
              )
              .map((c) => c.id),
          ],
      /** What stops the task (state PENDING), and where it goes back to. */
      pendency: r.pendency_title
        ? {
            title: hidden ? confidentialText(r.pendency_title, r.client_name) : r.pendency_title,
            since: r.pendency_since,
            returnsTo: r.pendency_state,
            dueDateIfSolvedToday: r.pendency_due,
          }
        : null,
      canOpenPendency:
        !locked && PAUSABLE_STATES.includes(r.state) && (user.role === UserRole.ADMIN || owns),
      canResolvePendency: r.state === ActivityState.PENDING && user.role === UserRole.ADMIN,
    };
  }

  private filters(q: ActivityListQuery, user: ClsUser, params: unknown[]) {
    const p = (v: unknown) => `$${params.push(v)}`;
    const where = ['a.deleted_at IS NULL'];
    if (user.role === UserRole.PARTNER) {
      // Server-side isolation: a partner only ever reaches its own company's activities.
      where.push(`a.partner_id = ${p(user.partnerId)}`, 'pr.active = true');
    } else if (q.partnerId === 'none') where.push('a.partner_id IS NULL');
    else if (q.partnerId) where.push(`a.partner_id = ${p(q.partnerId)}`);
    if (q.projectId) where.push(`a.project_id = ${p(q.projectId)}`);
    if (q.projectDeliverableId)
      where.push(`a.project_deliverable_id = ${p(q.projectDeliverableId)}`);
    if (q.deliverableTypeId) where.push(`a.deliverable_type_id = ${p(q.deliverableTypeId)}`);
    if (q.state) where.push(`a.state = ${p(q.state)}`);
    if (q.uf) where.push(`s.uf = ${p(q.uf.toUpperCase())}`);
    if (q.targetId) where.push(`s.target_id = ${p(q.targetId)}`);
    // Open work includes steps waiting for release: they can be started early.
    if (q.open) where.push(`a.state IN ${OPEN_STATES_SQL}`);
    // Several sites at once: terms separated by ";" (any of them matches), as in the PMO panel.
    const terms = searchTerms(q.search);
    if (terms.length) {
      const any = `ANY(${p(terms.map((t) => `%${escapeLike(t)}%`))}::text[])`;
      where.push(
        `(s.client_code ILIKE ${any} OR s.site_code ILIKE ${any} OR s.name ILIKE ${any} OR s.city ILIKE ${any})`,
      );
    }
    return where;
  }

  async list(q: ActivityListQuery, user: ClsUser) {
    const params: unknown[] = [todaySaoPaulo()];
    const where = this.filters(q, user, params);
    if (q.overdue) where.push(overdueSql('$1'));
    const rows: CardRow[] = await this.ds.query(
      `${CARD_SELECT('$1')}
        WHERE ${where.join(' AND ')}
        ORDER BY ${dueDateSql()} ASC NULLS LAST, s.client_code ASC, pd.position ASC
        LIMIT ${BOARD_LIMIT + 1}`,
      params,
    );
    const truncated = rows.length > BOARD_LIMIT;
    const columns = await this.boards.columnsOf(rows.map((r) => r.project_id));
    return {
      items: rows.slice(0, BOARD_LIMIT).map((r) => this.card(r, user, columns)),
      truncated,
      limit: BOARD_LIMIT,
      ...(seesAll(user.role) ? { unassigned: await this.unassignedCount(q, user) } : {}),
    };
  }

  /** Open tasks with no executor yet, with the board filters except the executor one. */
  private async unassignedCount(q: ActivityListQuery, user: ClsUser) {
    const params: unknown[] = [];
    const where = this.filters({ ...q, partnerId: undefined, open: true }, user, params);
    const rows: { n: number }[] = await this.ds.query(
      `SELECT COUNT(*)::int AS n FROM activities a
         JOIN sites s ON s.id = a.site_id
        WHERE ${where.join(' AND ')} AND a.partner_id IS NULL`,
      params,
    );
    return rows[0]?.n ?? 0;
  }

  /** Every task exists and is of this project; otherwise the whole request is refused. */
  private async assertOfProject(manager: EntityManager, ids: string[], projectId: string) {
    const owned: { n: number }[] = await manager.query(
      `SELECT COUNT(*)::int AS n FROM activities WHERE id = ANY($1) AND project_id = $2 AND deleted_at IS NULL`,
      [ids, projectId],
    );
    if ((owned[0]?.n ?? 0) !== ids.length)
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'Algumas tarefas selecionadas não existem mais ou são de outro projeto. Atualize o quadro.',
      );
  }

  /** Planned dates of many tasks of one project (the board's spreadsheet). */
  async planDates(dto: PlanDatesDto, user: ClsUser) {
    return withTransaction(this.ds, async (manager) => {
      await this.assertOfProject(
        manager,
        dto.dates.map((d) => d.activityId),
        dto.projectId,
      );
      const changed = await this.planning.setPlannedDates(manager, dto.dates, user.id);
      const res = { updated: changed.length };
      await this.audit.record('activities.dates', 'project', dto.projectId, res, manager);
      return res;
    });
  }

  async assign(dto: AssignActivitiesDto, user: ClsUser) {
    const outbox: Outbox = [];
    const selected = new Set(dto.activityIds);
    const ids = [...selected];
    const dates = dto.dates ?? [];
    if (dates.some((d) => !selected.has(d.activityId)))
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'Há data para uma tarefa que não está na seleção.',
      );
    const result = await withTransaction(this.ds, async (manager) => {
      await this.assertOfProject(manager, ids, dto.projectId);
      // Before the executor is told: the notice and the e-mail show the new deadlines.
      const redated = await this.planning.setPlannedDates(manager, dates, user.id, true);
      const datesUpdated = redated.length;
      if (dto.partnerId)
        await this.planning.notifyNewDates(manager, dto.partnerId, redated, outbox);
      const res = await this.planning.assignPartner(
        manager,
        { activityIds: ids },
        dto.partnerId,
        user.id,
        outbox,
      );
      await this.audit.record(
        'activities.assign',
        'project',
        dto.projectId,
        { partnerId: dto.partnerId, ...res, datesUpdated },
        manager,
      );
      return { ...res, datesUpdated };
    });
    await this.notifications.flush(outbox);
    return result;
  }

  /**
   * Deletes (logically) tasks selected on the board. A task already in a payment to the executor
   * (an active payout item) is kept and counted as skipped. The row stays as a tombstone: the
   * pipeline sync never creates it again, and its files and history are kept.
   */
  async remove(dto: DeleteActivitiesDto, user: ClsUser) {
    const outbox: Outbox = [];
    const ids = [...new Set(dto.activityIds)].sort();
    const result = await withTransaction(this.ds, async (manager) => {
      // The month closing does not lock the tasks it pays: its lock keeps a task from being
      // deleted while it goes into a payment.
      await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended('finance:closing', 0))`);
      // Same lock order as the other flows (by id); also checks the tasks belong to the project.
      const owned: { id: string }[] = await manager.query(
        `SELECT id FROM activities WHERE id = ANY($1) AND project_id = $2 AND deleted_at IS NULL
          ORDER BY id FOR UPDATE`,
        [ids, dto.projectId],
      );
      if (owned.length !== ids.length)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'Algumas tarefas selecionadas não existem mais ou são de outro projeto. Atualize o quadro.',
        );
      const rows: {
        id: string;
        site_id: string;
        partner_id: string | null;
        site_code: string;
        name: string;
      }[] = await manager.query(
        `WITH del AS (
             UPDATE activities a
                SET deleted_at = now(), updated_at = now(), updated_by = $2
              WHERE a.id = ANY($1) AND a.deleted_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM payout_items pi
                                 WHERE pi.activity_id = a.id AND pi.deleted_at IS NULL)
             RETURNING a.id, a.site_id, a.partner_id, a.deliverable_type_id
           )
           SELECT del.id, del.site_id, del.partner_id, s.site_code, dt.name
             FROM del JOIN sites s ON s.id = del.site_id
             JOIN deliverable_types dt ON dt.id = del.deliverable_type_id`,
        [ids, user.id],
      );
      const deletedIds = rows.map((r) => r.id);
      if (deletedIds.length) {
        // Open issues of a deleted task have nothing left to act on.
        await manager.query(
          `UPDATE issues SET status = 'RESOLVED', resolution = 'Tarefa excluída pelo admin.',
                  resolved_at = now(), resolved_by = $2, updated_at = now(), updated_by = $2
            WHERE activity_id = ANY($1) AND status = 'OPEN' AND deleted_at IS NULL`,
          [deletedIds, user.id],
        );
        const byPartner = new Map<string, typeof rows>();
        for (const r of rows)
          if (r.partner_id)
            byPartner.set(r.partner_id, [...(byPartner.get(r.partner_id) ?? []), r]);
        for (const [partnerId, list] of byPartner)
          await this.notifications.notifyPartner(
            manager,
            partnerId,
            {
              kind: 'REMOVED',
              title: list.length === 1 ? 'Tarefa excluída' : `${list.length} tarefas excluídas`,
              body:
                list.length === 1
                  ? `${list[0].site_code} · ${list[0].name} foi excluída pela equipe Rollup e saiu da sua lista.`
                  : 'A equipe Rollup excluiu estas tarefas; elas saíram da sua lista.',
              link: '/parceiro',
            },
            outbox,
          );
        await this.sync.syncSites(manager, [...new Set(rows.map((r) => r.site_id))], user.id);
      }
      const res = { deleted: deletedIds.length, skipped: ids.length - deletedIds.length };
      await this.audit.record(
        'activities.delete',
        'project',
        dto.projectId,
        { activityIds: deletedIds, skipped: res.skipped },
        manager,
      );
      return res;
    });
    await this.notifications.flush(outbox);
    return result;
  }

  /** Counters for the partner's home: what needs action and what is late. */
  async summary(user: ClsUser) {
    const params: unknown[] = [todaySaoPaulo()];
    const where = this.filters({}, user, params);
    const rows: { state: ActivityState; n: number; overdue: number; rework: number }[] =
      await this.ds.query(
        `SELECT a.state, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE ${overdueSql('$1')})::int AS overdue,
              COUNT(*) FILTER (WHERE a.rework_source IS NOT NULL AND a.state IN ('TODO','IN_PROGRESS'))::int AS rework
         FROM activities a JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL JOIN projects pr ON pr.id = a.project_id
        WHERE ${where.join(' AND ')}
        GROUP BY a.state`,
        params,
      );
    const byState = Object.fromEntries(rows.map((r) => [r.state, r.n])) as Partial<
      Record<ActivityState, number>
    >;
    return {
      byState,
      overdue: rows.reduce((s, r) => s + r.overdue, 0),
      rework: rows.reduce((s, r) => s + r.rework, 0),
    };
  }

  private async loadCard(
    id: string,
    user: ClsUser,
    manager: EntityManager = this.ds.manager,
    lock = false,
  ) {
    if (lock) await manager.query(`SELECT id FROM activities WHERE id = $1 FOR UPDATE`, [id]);
    const params: unknown[] = [todaySaoPaulo(), id];
    const where = this.filters({}, user, params);
    const rows: CardRow[] = await manager.query(
      `${CARD_SELECT('$1')} WHERE a.id = $2 AND ${where.join(' AND ')}`,
      params,
    );
    // Partners get the same 404 for "does not exist" and "belongs to another company".
    if (!rows[0]) throw new ResourceNotFoundException('Atividade');
    return rows[0];
  }

  async get(id: string, user: ClsUser) {
    const row = await this.loadCard(id, user);
    const partnerView = user.role === UserRole.PARTNER;
    const columns = await this.boards.columnsOf([row.project_id]);
    const [
      submissions,
      inputPackage,
      previousFiles,
      events,
      categories,
      pipeline,
      [work],
      pendencies,
    ] = await Promise.all([
      this.files.list({ activityId: id, kind: FileKind.SUBMISSION }, partnerView),
      this.files.list(
        { siteId: row.site_id, kind: FileKind.INPUT_PACKAGE, packageFor: id },
        partnerView,
      ),
      this.files.list({ beforeTask: id }, partnerView),
      this.ds.query<EventRow[]>(
        `SELECT e.id, e.kind, e.from_state, e.to_state, e.revision, e.action, e.reason, e.data, e.created_at,
                u.name AS user_name, u.role AS user_role, rc.name AS category
           FROM activity_events e
           LEFT JOIN users u ON u.id = e.created_by
           LEFT JOIN rejection_categories rc ON rc.id = e.rejection_category_id
          WHERE e.activity_id = $1
          ORDER BY e.created_at DESC, e.id
          LIMIT 300`,
        [id],
      ),
      this.ds.query<{ id: string; name: string }[]>(
        `SELECT id, name FROM rejection_categories WHERE project_id = $1 AND active = true AND deleted_at IS NULL ORDER BY position, name`,
        [row.project_id],
      ),
      this.ds.query<PipelineRow[]>(
        `SELECT a.id, a.state, dt.code, dt.name, pa.name AS partner_name,
                a.started_at, a.last_delivered_at, a.approved_at, a.sent_at, a.client_approved_at
           FROM activities a
           JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
           JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
           LEFT JOIN partners pa ON pa.id = a.partner_id
          WHERE a.site_id = $1 AND a.deleted_at IS NULL ORDER BY pd.position`,
        [row.site_id],
      ),
      // What will be done on the site (scope and its detail, e.g. everything the PMO sheet says).
      this.ds.query<
        {
          scope: string | null;
          scope_detail: string | null;
          tower_owner: string | null;
          client_name: string;
        }[]
      >(
        `SELECT sc.name AS scope, s.scope_detail, s.tower_owner, pr.client_name FROM sites s
           JOIN projects pr ON pr.id = s.project_id
           LEFT JOIN scopes sc ON sc.id = s.scope_id
          WHERE s.id = $1`,
        [row.site_id],
      ),
      this.pendencies.list(this.ds.manager, row, user),
    ]);
    const card = this.card(row, user, columns);
    // Confidential project: the executor never sees the client, not even inside a text someone wrote.
    const hide = (text: string | null) =>
      partnerView && row.confidential ? confidentialText(text, row.client_name) : text;
    const trails = await this.trails(
      partnerView ? [row.id] : pipeline.map((p) => p.id),
      partnerView,
      hide,
    );
    return {
      ...card,
      site: {
        ...card.site,
        scope: work?.scope ?? null,
        scopeDetail: hide(work?.scope_detail ?? null),
        towerOwner: hide(work?.tower_owner ?? null),
      },
      // AI pre-review gate of the first delivery (details and findings: GET :id/ai-review).
      aiReview: {
        required: row.ai_review_required,
        status: row.ai_review_status,
        errorCode: row.ai_review_error_code,
        stale: row.ai_review_stale,
        // The executor's own note, already filled in when delivering by hand.
        deliveryNote: partnerView ? row.ai_review_delivery_note : null,
      },
      // The site's timeline: every step, who does it and when it moved. The executor of any step sees
      // the names of the others on this site (and, of the earlier ones, the files), even before its own release.
      pipeline: pipeline.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        state: p.state,
        stateLabel: STATE_LABEL[p.state],
        executor: p.partner_name,
        startedAt: p.started_at,
        deliveredAt: p.last_delivered_at,
        approvedAt: p.approved_at,
        sentAt: p.sent_at,
        clientApprovedAt: p.client_approved_at,
        /**
         * What happened to each revision and who did it (admin and PMO: every step; the executor:
         * only this task, with the team's names hidden). Empty when not shown.
         */
        trail: trails.get(p.id) ?? [],
      })),
      /** Every pendency the task had, the newest first. */
      pendencies,
      /** Where the user may put it from the task page, with what each column asks for. */
      columnOptions: card.columnTargets.map((key) => {
        const c = columns.find((x) => x.id === key);
        return {
          key,
          title: c?.title ?? BOARD_LABEL[row.state],
          fields: c?.fields ?? [],
          missing: c ? missingRequirement(c, this.standing(row)) : null,
        };
      }),
      submissions,
      inputPackage,
      // Deliveries and attachments of the steps before this one (grouped by `activity` on screen).
      previousFiles,
      rejectionCategories: user.role === UserRole.ADMIN ? categories : [],
      allowedExtensions: (await this.catalog.settings()).allowedExtensions,
      reviews: (await this.reviews.listFor(id, partnerView)).map((r) => ({
        ...r,
        reason: hide(r.reason),
      })),
      // Reviewer-only: checklist to answer and attachments not yet tied to a decision.
      checklist:
        user.role === UserRole.ADMIN
          ? await this.reviews.checklistFor(row.project_id, row.deliverable_type_id)
          : [],
      // Admin: named slots to file task attachments under.
      attachmentFields:
        user.role === UserRole.ADMIN
          ? await this.ds.query<{ id: string; name: string }[]>(
              `SELECT id, name FROM attachment_fields WHERE project_id = $1 AND active = true AND deleted_at IS NULL ORDER BY position, name`,
              [row.project_id],
            )
          : [],
      pendingAttachments:
        user.role === UserRole.ADMIN
          ? await this.files.list({
              activityId: id,
              kind: FileKind.REVIEW_ATTACHMENT,
              unlinked: true,
            })
          : [],
      history: events
        .filter((e) => this.seesEvent(e, columns, user))
        .map((e) => ({
          id: e.id,
          kind: e.kind,
          fromState: e.from_state,
          toState: e.to_state,
          revision: e.revision,
          action: e.action,
          reason: hide(e.reason),
          category: e.category,
          // Partners never see other companies (reassignment data) nor internal user names.
          data:
            partnerView && e.kind === 'ASSIGN'
              ? null
              : e.kind === 'COLUMN' && e.data
                ? { ...e.data, values: this.columnValues(e.data, hide) }
                : typeof e.data?.note === 'string'
                  ? { ...e.data, note: hide(e.data.note) }
                  : e.data,
          createdAt: e.created_at,
          userName:
            partnerView && e.user_role !== 'PARTNER'
              ? e.user_name
                ? 'Equipe Rollup'
                : null
              : e.user_name,
        })),
    };
  }

  /** Trail of each task (activity-trail.ts): its events and who uploaded each revision's files. */
  private async trails(
    activityIds: string[],
    partnerView: boolean,
    hide: (text: string | null) => string | null,
  ) {
    const [events, uploads] = await Promise.all([
      this.ds.query<TrailEvent[]>(
        `SELECT e.activity_id, e.kind::text AS kind, e.action, e.revision, e.reason, e.data, e.created_at,
                u.name AS user_name, u.role::text AS user_role, rc.name AS category
           FROM activity_events e
           LEFT JOIN users u ON u.id = e.created_by
           LEFT JOIN rejection_categories rc ON rc.id = e.rejection_category_id
          WHERE e.activity_id = ANY($1) AND e.kind IN ('STATE', 'RELEASE')
          ORDER BY e.created_at, e.id`,
        [activityIds],
      ),
      this.ds.query<{ activity_id: string; revision: number; names: string[] }[]>(
        `SELECT f.activity_id, f.revision, array_agg(DISTINCT u.name ORDER BY u.name) AS names
           FROM files f JOIN users u ON u.id = f.created_by
          WHERE f.activity_id = ANY($1) AND f.kind = 'SUBMISSION' AND f.status = 'READY'
            AND f.deleted_at IS NULL
          GROUP BY f.activity_id, f.revision`,
        [activityIds],
      ),
    ]);
    const result = new Map<string, TrailRound[]>();
    for (const id of activityIds) {
      const uploaders = new Map(
        uploads.filter((u) => u.activity_id === id).map((u) => [u.revision, u.names]),
      );
      result.set(
        id,
        trailOf(
          events.filter((e) => e.activity_id === id).map((e) => ({ ...e, reason: hide(e.reason) })),
          uploaders,
          { partnerView },
        ),
      );
    }
    return result;
  }

  /**
   * Applies a pipeline action. `opts.source` marks an action taken by the system on the user's
   * behalf (the AI pre-review's automatic delivery) in the event history. `opts.precondition`
   * runs inside the transaction, under the task's row lock, before the rules: throwing there
   * cancels the action (the automatic delivery re-checks the executor and the analysed file).
   */
  async transition(
    id: string,
    dto: TransitionDto,
    user: ClsUser,
    opts: {
      source?: 'AI_REVIEW';
      precondition?: (manager: EntityManager) => Promise<void>;
    } = {},
  ) {
    // A stuck pre-review is failed (TIMEOUT) before the gate is read; committed on its own, so it
    // holds even when the delivery is refused.
    if (dto.action === TransitionAction.DELIVER) await this.aiReviews.expire(id);
    const outbox: Outbox = [];
    const result = await withTransaction(this.ds, async (manager) => {
      const row = await this.loadCard(id, user, manager, true);
      this.assertFresh(row, dto.expectedState);
      await opts.precondition?.(manager);
      await this.assertMayTake(manager, row, user);
      if (dto.rejectionCategoryId) {
        const ok: unknown[] = await manager.query(
          `SELECT 1 FROM rejection_categories WHERE id = $1 AND project_id = $2 AND deleted_at IS NULL`,
          [dto.rejectionCategoryId, row.project_id],
        );
        if (!ok.length)
          throw new BusinessException(
            CommonErrorCodes.VALIDATION_FAILED,
            'Categoria de reprovação inválida.',
          );
      }
      const to = await this.applyStep(manager, row, dto.action, dto, user, outbox, opts.source);
      await this.audit.record(
        'activity.transition',
        'activity',
        id,
        { action: dto.action, from: row.state, to, revision: row.revision },
        manager,
      );
      return { id, action: dto.action, label: ACTION_LABEL[dto.action] };
    });
    await this.notifications.flush(outbox);
    return { ...result, activity: await this.get(id, user) };
  }

  /**
   * Admin moves the card on the board: A fazer ⇄ On hold, or to a later column in the executor's
   * place (the executor forgot): each step in between is recorded as a normal action marked
   * ADMIN_MOVE, without the executor-side requirements (file, AI pre-review, input package,
   * checklist). The executor gets
   * one e-mail saying from where to where, and who moved it (to Aprovado pelo cliente, it is the
   * client approval notice that says so).
   */
  async move(id: string, dto: MoveActivityDto, user: ClsUser) {
    const outbox: Outbox = [];
    await withTransaction(this.ds, async (manager) => {
      let row = await this.loadCard(id, user, manager, true);
      this.assertFresh(row, dto.expectedState);
      const from = row.state;
      await this.assertMayTake(manager, row, user);
      if (!availableMoves(contextOf(row), actorOf(user)).includes(dto.to))
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          movePath(from, dto.to) && awaitsClient(contextOf(row))
            ? awaitsClientMessage(contextOf(row))
            : movePath(from, dto.to) && !row.partner_id
              ? 'Atribua um executor antes de mover esta tarefa.'
              : `Não é possível mover de "${BOARD_LABEL[from]}" para "${BOARD_LABEL[dto.to]}".`,
        );
      const path = movePath(from, dto.to)!;
      // Delivering (or Aguardando liberação → A fazer) needs the delivery released, as by hand.
      if (!row.delivery_released_at && (!path.length || path.includes(TransitionAction.DELIVER))) {
        await this.planning.release(manager, [id], user.id);
        row = await this.loadCard(id, user, manager, true);
      }
      // Into On hold, or out of it (also on the way to a later column).
      const hold = dto.to === ActivityState.ON_HOLD;
      if (hold || row.state === ActivityState.ON_HOLD) {
        await this.planning.setHold(manager, id, hold, user.id);
        row = await this.loadCard(id, user, manager, true);
      }
      const moved = `${user.name}, da equipe Rollup, moveu esta tarefa de "${BOARD_LABEL[from]}" para "${BOARD_LABEL[dto.to]}".`;
      const steps = movePath(row.state, dto.to) ?? [];
      for (const [i, action] of steps.entries()) {
        // Who does the next steps goes with the last action only (told once).
        await this.applyStep(
          manager,
          row,
          action,
          {
            override: true,
            ...(i === steps.length - 1 && {
              nextPartners: dto.nextPartners,
              nextPartnerId: dto.nextPartnerId,
            }),
            moved,
          },
          user,
          outbox,
          'ADMIN_MOVE',
        );
        row = await this.loadCard(id, user, manager, true);
      }
      if (row.state !== dto.to)
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          `Não foi possível mover para "${BOARD_LABEL[dto.to]}".`,
        );
      if (dto.columnId) await this.putInColumn(manager, row, dto.columnId, dto.values ?? {}, user);
      if (dto.to !== ActivityState.CLIENT_APPROVED)
        await this.notifications.notifyPartner(
          manager,
          row.partner_id,
          {
            kind: 'MOVED',
            title: `Tarefa movida para "${BOARD_LABEL[dto.to]}"`,
            body: `${row.site_code} · ${row.deliverable_name} (${revisionLabel(row.revision)})\n${moved}`,
            link: `/parceiro/atividades/${row.id}`,
          },
          outbox,
        );
      await this.audit.record(
        'activity.move',
        'activity',
        id,
        { from, to: dto.to, path, revision: row.revision },
        manager,
      );
    });
    await this.notifications.flush(outbox);
    return this.get(id, user);
  }

  /**
   * One pipeline action on a locked card, with all its effects: dates, the STATE event, the
   * review, the notices and the site sync. `override` (admin move) waives the executor-side
   * requirements and replaces the per-step notices with the single e-mail of `move`.
   */
  private async applyStep(
    manager: EntityManager,
    row: CardRow,
    action: TransitionAction,
    dto: Omit<TransitionDto, 'action' | 'expectedState'> & { override?: boolean; moved?: string },
    user: ClsUser,
    outbox: Outbox,
    source?: 'AI_REVIEW' | 'ADMIN_MOVE',
  ) {
    const id = row.id;
    const res = evaluateTransition(action, contextOf(row), actorOf(user), dto);
    if (!res.ok) throw new BusinessException(CommonErrorCodes[res.code], res.message);

    const today = todaySaoPaulo();
    const set: string[] = [
      'state = $2',
      'board_column_id = NULL',
      'updated_at = now()',
      'updated_by = $3',
    ];
    const params: unknown[] = [id, res.to, user.id];
    switch (action) {
      case TransitionAction.START:
        set.push('started_at = COALESCE(started_at, now())');
        break;
      case TransitionAction.DELIVER:
        set.push(
          'first_delivered_at = COALESCE(first_delivered_at, now())',
          'last_delivered_at = now()',
          'rework_source = NULL',
        );
        break;
      case TransitionAction.APPROVE:
        set.push(
          'approved_at = now()',
          `actual_date = COALESCE(actual_date, $${params.push(today)}::date)`,
        );
        break;
      case TransitionAction.SEND_TO_CLIENT:
        set.push('sent_at = now()');
        break;
      case TransitionAction.CLIENT_APPROVE:
        set.push('client_approved_at = now()');
        break;
      case TransitionAction.REJECT:
      case TransitionAction.CLIENT_RETURN:
        // Back to work on a new revision: the completion date is no longer valid.
        set.push(
          'revision = revision + 1',
          `rework_source = $${params.push(res.reworkSource)}`,
          'actual_date = NULL',
          'approved_at = NULL',
        );
        break;
      default:
        break;
    }
    await manager.query(`UPDATE activities SET ${set.join(', ')} WHERE id = $1`, params);
    // Real clock: the steps of one admin move keep their order in the history.
    await manager.query(
      `INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, from_state, to_state, revision, action,
                                    reason, rejection_category_id, data, created_by, created_at)
       VALUES ($1, $2, $3, $4, 'STATE', $5, $6, $7, $8, $9, $10, $11, $12, clock_timestamp())`,
      [
        id,
        row.project_id,
        row.site_id,
        row.partner_id,
        row.state,
        res.to,
        row.revision,
        action,
        dto.reason ?? null,
        dto.rejectionCategoryId ?? null,
        eventData(
          res.revisionIncrement ? row.revision + 1 : null,
          source,
          action === TransitionAction.DELIVER ? dto.note : null,
        ),
        user.id,
      ],
    );
    // The note left with the pre-review request was for this delivery: used once.
    if (action === TransitionAction.DELIVER)
      await manager.query(
        `UPDATE ai_reviews SET delivery_note = NULL WHERE activity_id = $1 AND delivery_note IS NOT NULL`,
        [id],
      );
    await this.reviews.record(manager, row, action, dto, user.id);
    if (!dto.override) await this.announce(manager, row, action, dto, user, outbox);
    // Unblocks the next deliverable / refreshes the site stage.
    await this.sync.syncSites(manager, [row.site_id], user.id);
    if (action === TransitionAction.APPROVE && dto.nextPartners?.length)
      await this.assignNextSteps(manager, row, dto.nextPartners, user, outbox);
    if (action === TransitionAction.CLIENT_APPROVE)
      await this.announceClientApproval(manager, row, dto, user, outbox);
    return res.to;
  }

  /**
   * Internal approval: gives the next steps of the site to who was chosen, in the same transaction,
   * with the usual notice of a new task. Only steps still with no executor: one set meanwhile is
   * never replaced. Runs after the sync, so the notice tells whether the step is already released.
   */
  private async assignNextSteps(
    manager: EntityManager,
    row: CardRow,
    nextPartners: { activityId: string; partnerId: string }[],
    user: ClsUser,
    outbox: Outbox,
  ) {
    const next = new Set((row.next_steps ?? []).map((n) => n.id));
    const chosen = new Map(
      nextPartners.filter((p) => next.has(p.activityId)).map((p) => [p.activityId, p.partnerId]),
    );
    if (!chosen.size) return;
    const free: { id: string }[] = await manager.query(
      `SELECT id FROM activities
        WHERE id = ANY($1) AND partner_id IS NULL AND deleted_at IS NULL AND state IN ${OPEN_STATES_SQL}
        ORDER BY id FOR UPDATE`,
      [[...chosen.keys()]],
    );
    const byPartner = new Map<string, string[]>();
    for (const { id } of free) {
      const partnerId = chosen.get(id)!;
      byPartner.set(partnerId, [...(byPartner.get(partnerId) ?? []), id]);
    }
    for (const [partnerId, activityIds] of byPartner)
      await this.planning.assignPartner(manager, { activityIds }, partnerId, user.id, outbox);
  }

  /**
   * The client approved a document: e-mail to who made it and to who does each next step of the
   * site (PPI and BOQ in parallel are both next steps of the Pré-Solução), one message per person.
   * A next step with no executor gets the one in `nextPartners` (or, from older clients,
   * `nextPartnerId` for the first of them), in the same transaction; without one nobody is told
   * until someone is assigned. Runs after the sync, so the next steps are already released.
   */
  private async announceClientApproval(
    manager: EntityManager,
    row: CardRow,
    dto: {
      nextPartners?: { activityId: string; partnerId: string }[];
      nextPartnerId?: string | null;
      moved?: string;
    },
    user: ClsUser,
    outbox: Outbox,
  ) {
    const ids = (row.next_steps ?? []).map((n) => n.id);
    const locked: {
      id: string;
      state: ActivityState;
      partner_id: string | null;
      due: string | null;
    }[] = ids.length
      ? await manager.query(
          `SELECT a.id, a.state, a.partner_id, to_char(${dueDateSql()}, 'DD/MM/YYYY') AS due
             FROM activities a WHERE a.id = ANY($1) AND a.deleted_at IS NULL FOR UPDATE`,
          [ids],
        )
      : [];
    const current = new Map(locked.map((l) => [l.id, l]));
    // Already delivered (parallel work): nobody has anything to do about it.
    const next = (row.next_steps ?? [])
      .filter((n) => current.has(n.id) && OPEN_STATES.includes(current.get(n.id)!.state))
      .map((n) => {
        const c = current.get(n.id)!;
        return { id: n.id, name: n.name, state: c.state, partnerId: c.partner_id, due: c.due };
      });

    const chosen = new Map((dto.nextPartners ?? []).map((p) => [p.activityId, p.partnerId]));
    const unassigned = next.filter((n) => !n.partnerId);
    if (dto.nextPartnerId && unassigned[0] && !chosen.has(unassigned[0].id))
      chosen.set(unassigned[0].id, dto.nextPartnerId);
    for (const n of unassigned) {
      const partnerId = chosen.get(n.id);
      if (!partnerId) continue;
      await this.planning.assignPartner(
        manager,
        { activityIds: [n.id] },
        partnerId,
        user.id,
        outbox,
        false,
      );
      n.partnerId = partnerId;
    }

    const approved = `${row.site_code} · ${row.deliverable_name}`;
    const statusOf = (n: (typeof next)[number]) =>
      n.state === ActivityState.ON_HOLD
        ? 'está em On hold: aguarde a equipe Rollup colocar em A fazer.'
        : n.state === ActivityState.PENDING
          ? 'está parada por uma pendência: a equipe Rollup avisa quando ela for resolvida.'
          : `${n.state === ActivityState.IN_PROGRESS ? 'segue em andamento, com a entrega liberada' : 'está liberada, em A fazer'}${n.due ? ` (prazo ${n.due})` : ''}.`;
    const linkOf = (steps: typeof next) =>
      steps.length === 1 ? `/parceiro/atividades/${steps[0].id}` : '/parceiro';
    const byPartner = new Map<string, typeof next>();
    for (const n of next)
      if (n.partnerId) byPartner.set(n.partnerId, [...(byPartner.get(n.partnerId) ?? []), n]);

    const own = row.partner_id ? (byPartner.get(row.partner_id) ?? []) : [];
    await this.notifications.notifyPartner(
      manager,
      row.partner_id,
      {
        kind: 'APPROVED',
        title: `Aprovado pelo cliente: ${approved}`,
        body: [
          `O cliente aprovou ${approved} (${revisionLabel(row.revision)}).`,
          dto.moved,
          ...own.map((n) => `A próxima etapa deste site também é sua: ${n.name} ${statusOf(n)}`),
        ]
          .filter(Boolean)
          .join('\n'),
        link: own.length ? linkOf(own) : `/parceiro/atividades/${row.id}`,
      },
      outbox,
    );
    for (const [partnerId, steps] of byPartner) {
      if (partnerId === row.partner_id) continue;
      const names = steps.map((n) => n.name).join(' e ');
      await this.notifications.notifyPartner(
        manager,
        partnerId,
        {
          kind: 'NEXT_STEP',
          title:
            steps.length === 1
              ? `A próxima etapa é sua: ${row.site_code} · ${names}`
              : `As próximas etapas são suas: ${row.site_code} · ${names}`,
          body: [
            `O cliente aprovou ${approved}.`,
            ...steps.map((n) => `A próxima etapa deste site, ${n.name}, ${statusOf(n)}`),
          ].join('\n'),
          link: linkOf(steps),
        },
        outbox,
      );
    }
  }

  /**
   * Who hears about a transition: deliveries and recalls → admins who have it on (bell + e-mail); decisions → the
   * partner (rework also by e-mail). The client's approval has its own (announceClientApproval).
   */
  private async announce(
    manager: EntityManager,
    row: CardRow,
    action: TransitionAction,
    dto: Pick<TransitionDto, 'reason' | 'note'>,
    user: ClsUser,
    outbox: Outbox,
  ) {
    const what = `${row.site_code} · ${row.deliverable_name} (${revisionLabel(row.revision)})`;
    const partnerLink = `/parceiro/atividades/${row.id}`;
    switch (action) {
      case TransitionAction.DELIVER:
        await this.notifications.notifyAdmins(
          manager,
          {
            kind: 'DELIVERED',
            title: 'Nova entrega para revisar',
            body: `${what} — ${row.partner_name ?? 'parceiro'}${dto.note ? `\nObservação: ${dto.note}` : ''}`,
            link: `/admin/atividades/${row.id}`,
          },
          outbox,
          user.id,
          'deliveries',
        );
        break;
      case TransitionAction.RECALL:
        await this.notifications.notifyAdmins(
          manager,
          {
            kind: 'RECALLED',
            title: 'Entrega resgatada pelo executor',
            body: `${what} — ${row.partner_name ?? 'parceiro'}\nVoltou para "Em andamento" para ajustes; será entregue de novo.`,
            link: `/admin/atividades/${row.id}`,
          },
          outbox,
          user.id,
          'deliveries',
        );
        break;
      case TransitionAction.REJECT:
      case TransitionAction.CLIENT_RETURN:
        await this.notifications.notifyPartner(
          manager,
          row.partner_id,
          {
            kind: 'REWORK',
            title:
              action === TransitionAction.REJECT
                ? 'Entrega reprovada'
                : 'Documento devolvido pelo cliente',
            body: `${what}: ${(row.confidential ? confidentialText(dto.reason ?? '', row.client_name) : dto.reason) ?? ''}\nEnvie a ${revisionLabel(row.revision + 1)}.`,
            link: partnerLink,
          },
          outbox,
        );
        break;
      case TransitionAction.APPROVE:
        await this.notifications.notifyPartner(manager, row.partner_id, {
          kind: 'APPROVED',
          title: 'Entrega aprovada',
          body: what,
          link: partnerLink,
        });
        break;
      default:
        break;
    }
  }

  private assertFresh(row: CardRow, expected: ActivityState) {
    if (row.state !== expected)
      throw new ConflictException(
        CommonErrorCodes.STALE_STATE,
        `Esta atividade mudou para "${STATE_LABEL[row.state]}" enquanto você olhava. Atualize a tela.`,
        { state: row.state },
      );
  }

  /** What a created column may require, as the task stands. */
  private standing(row: CardRow) {
    return {
      hasExecutor: row.partner_id !== null,
      hasSubmission: row.has_submission,
      hasDueDate: row.due_date !== null,
    };
  }

  /** A column's comings and goings are told only to who sees every column they name. */
  private seesEvent(e: EventRow, columns: BoardColumnRules[], user: ClsUser) {
    if (e.kind !== 'COLUMN') return true;
    const sides = [e.data?.from, e.data?.to].filter(Boolean) as { id: string }[];
    return sides.every((s) => {
      const c = columns.find((x) => x.id === s.id);
      // Deleted column: only the admins keep its history.
      return c ? canView(c, user) : user.role === UserRole.ADMIN;
    });
  }

  private columnValues(
    data: Record<string, unknown>,
    hide: (text: string | null) => string | null,
  ) {
    const values = (data.values ?? []) as { label: string; value: string | boolean }[];
    return values.map((v) => ({
      ...v,
      value: typeof v.value === 'string' ? hide(v.value) : v.value,
    }));
  }

  /** "Quem mexe": a card in a created column only leaves it by who may take it out. */
  private async assertMayTake(manager: EntityManager, row: CardRow, user: ClsUser) {
    if (!row.board_column_id) return;
    const column = columnOf(row, await this.boards.columnsOf([row.project_id], manager));
    if (!column || canTake(column, user)) return;
    throw new UnauthorizedOperationException(
      canView(column, user)
        ? `Você não tem permissão para tirar tarefas da coluna "${column.title}".`
        : 'A equipe Rollup separou esta tarefa no quadro: só quem foi autorizado pode movê-la agora.',
    );
  }

  /** Puts a locked card in a created column of its own step, with what the column asks for. */
  private async putInColumn(
    manager: EntityManager,
    row: CardRow,
    columnId: string,
    values: Record<string, unknown>,
    user: ClsUser,
  ) {
    // Neither deleted nor hung from another step while the card goes in.
    await manager.query(`SELECT id FROM board_columns WHERE id = $1 FOR SHARE`, [columnId]);
    const columns = await this.boards.columnsOf([row.project_id], manager);
    const to = columns.find((c) => c.id === columnId);
    if (!to || !canView(to, user)) throw new ResourceNotFoundException('Coluna');
    if (!canPut(to, user))
      throw new UnauthorizedOperationException(
        `Você não tem permissão para colocar tarefas na coluna "${to.title}".`,
      );
    if (to.baseState !== row.state)
      throw new BusinessException(
        CommonErrorCodes.TRANSITION_NOT_ALLOWED,
        `A coluna "${to.title}" só recebe tarefas em "${BOARD_LABEL[to.baseState]}".`,
      );
    const missing = missingRequirement(to, this.standing(row));
    if (missing) throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, missing);
    const read = readFields(to.fields, values);
    if (!read.ok) throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, read.message);
    await this.recordColumn(manager, row, columnOf(row, columns), to, read.filled, user);
  }

  private async recordColumn(
    manager: EntityManager,
    row: CardRow,
    from: BoardColumnRules | null,
    to: BoardColumnRules | null,
    values: unknown[],
    user: ClsUser,
  ) {
    const side = (c: BoardColumnRules | null) => (c ? { id: c.id, title: c.title } : null);
    await manager.query(
      `UPDATE activities SET board_column_id = $2, updated_at = now(), updated_by = $3 WHERE id = $1`,
      [row.id, to?.id ?? null, user.id],
    );
    await manager.query(
      `INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, data, created_by, created_at)
       VALUES ($1, $2, $3, $4, 'COLUMN', $5, 'COLUMN', $6, $7, clock_timestamp())`,
      [
        row.id,
        row.project_id,
        row.site_id,
        row.partner_id,
        row.revision,
        { from: side(from), to: side(to), values },
        user.id,
      ],
    );
    await this.audit.record(
      'activity.column',
      'activity',
      row.id,
      { from: from?.title ?? null, to: to?.title ?? null },
      manager,
    );
  }

  /**
   * Puts the card in a created column of the step it is in, or takes it out (`columnId` null). Open
   * to every role: who may do it is what each column says (board.rules.ts).
   */
  async setColumn(id: string, dto: SetColumnDto, user: ClsUser) {
    await withTransaction(this.ds, async (manager) => {
      const row = await this.loadCard(id, user, manager, true);
      this.assertFresh(row, dto.expectedState);
      const current = columnOf(row, await this.boards.columnsOf([row.project_id], manager));
      if ((current?.id ?? null) === dto.columnId) return;
      await this.assertMayTake(manager, row, user);
      if (dto.columnId) await this.putInColumn(manager, row, dto.columnId, dto.values ?? {}, user);
      else await this.recordColumn(manager, row, current, null, [], user);
    });
    return this.get(id, user);
  }

  async comments(id: string, user: ClsUser) {
    const row = await this.loadCard(id, user);
    return { items: await this.discussion.list(this.ds.manager, row, user) };
  }

  async addComment(id: string, dto: AddCommentDto, user: ClsUser) {
    const row = await this.loadCard(id, user);
    await withTransaction(this.ds, async (manager) => {
      const commentId = await this.discussion.add(manager, row, dto.text, user);
      await this.audit.record('activity.comment', 'activity', id, { commentId }, manager);
    });
    return { items: await this.discussion.list(this.ds.manager, row, user) };
  }

  /** Stops the task until the problem is solved (admin, or the executor on its own task). */
  async openPendency(id: string, dto: OpenPendencyDto, user: ClsUser) {
    const outbox: Outbox = [];
    await withTransaction(this.ds, async (manager) => {
      const row = await this.loadCard(id, user, manager, true);
      this.assertFresh(row, dto.expectedState);
      await this.assertMayTake(manager, row, user);
      const issueId = await this.pendencies.open(manager, row, dto, user, outbox);
      await this.audit.record(
        'activity.pendency.open',
        'activity',
        id,
        { issueId, from: row.state },
        manager,
      );
    });
    await this.notifications.flush(outbox);
    return this.get(id, user);
  }

  /** Admin registers who solved it, when and how: the task goes back to where it was. */
  async resolvePendency(id: string, dto: ResolvePendencyDto, user: ClsUser) {
    const outbox: Outbox = [];
    await withTransaction(this.ds, async (manager) => {
      const row = await this.loadCard(id, user, manager, true);
      const res = await this.pendencies.resolve(manager, row, dto, user, outbox);
      await this.audit.record('activity.pendency.resolve', 'activity', id, { ...res }, manager);
    });
    await this.notifications.flush(outbox);
    return this.get(id, user);
  }

  /** Partner's own delivery forecast (or the admin on its behalf). */
  async setForecast(id: string, dto: ForecastDto, user: ClsUser) {
    await withTransaction(this.ds, async (manager) => {
      const row = await this.loadCard(id, user, manager, true);
      if (!OPEN_STATES.includes(row.state))
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          'A previsão só pode ser informada para atividades a fazer ou em execução.',
        );
      if (row.forecast_date === dto.forecastDate) return;
      await manager.query(
        `UPDATE activities SET forecast_date = $2, updated_at = now(), updated_by = $3 WHERE id = $1`,
        [id, dto.forecastDate, user.id],
      );
      await manager.query(
        `INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, reason, data, created_by)
         VALUES ($1, $2, $3, $4, 'FORECAST', $5, 'FORECAST', $6, $7, $8)`,
        [
          id,
          row.project_id,
          row.site_id,
          row.partner_id,
          row.revision,
          dto.note ?? null,
          { from: row.forecast_date, to: dto.forecastDate },
          user.id,
        ],
      );
    });
    return this.get(id, user);
  }

  /**
   * Releases the delivery by hand before the previous step is approved (parallel work). The step
   * becomes A fazer (if not started) and its SLA clock starts once the input package is ready.
   * Refused in a project that waits for the client's approval.
   */
  async release(id: string, user: ClsUser) {
    await withTransaction(this.ds, async (manager) => {
      const row = await this.loadCard(id, user, manager, true);
      if (row.delivery_released_at) return;
      if (!OPEN_STATES.includes(row.state))
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          `Não há entrega a liberar em "${STATE_LABEL[row.state]}".`,
        );
      if (awaitsClient(contextOf(row)))
        throw new BusinessException(
          CommonErrorCodes.ACTIVITY_BLOCKED,
          awaitsClientMessage(contextOf(row)),
        );
      await this.assertMayTake(manager, row, user);
      await this.planning.release(manager, [id], user.id);
      await this.audit.record('activity.release', 'activity', id, undefined, manager);
    });
    return this.get(id, user);
  }

  async setFlow(id: string, status: FlowStatus, user: ClsUser) {
    await withTransaction(this.ds, async (manager) => {
      const row = await this.loadCard(id, user, manager, true);
      if (row.state === ActivityState.PENDING)
        throw new BusinessException(
          CommonErrorCodes.FLOW_NOT_EDITABLE,
          'Resolva a pendência antes de mudar a situação desta etapa no fluxo.',
        );
      await this.assertMayTake(manager, row, user);
      if (row.first_delivered_at || !FLOW_EDITABLE_STATES.includes(row.state))
        throw new BusinessException(
          CommonErrorCodes.FLOW_NOT_EDITABLE,
          'Esta etapa já teve entrega: ela não pode mais sair do fluxo do site.',
        );
      await this.planning.applyFlow(manager, [id], status, user.id);
      await this.audit.record('activity.flow', 'activity', id, { status }, manager);
    });
    return this.get(id, user);
  }

  /** Admin planning of a single activity (dates, completion date, executor). */
  async update(id: string, dto: UpdateActivityDto, user: ClsUser) {
    const outbox: Outbox = [];
    await withTransaction(this.ds, async (manager) => {
      const row = await this.loadCard(id, user, manager, true);
      const scope = { siteIds: [row.site_id], projectDeliverableId: row.project_deliverable_id };
      if (dto.partnerId !== undefined) {
        if (!OPEN_STATES.includes(row.state))
          throw new BusinessException(
            CommonErrorCodes.TRANSITION_NOT_ALLOWED,
            'Depois da entrega não é possível trocar o executor.',
          );
        await this.planning.assignPartner(
          manager,
          { activityIds: [id] },
          dto.partnerId,
          user.id,
          outbox,
        );
      }
      if (dto.plannedDate !== undefined || dto.replannedDate !== undefined)
        await this.planning.setDates(
          manager,
          scope,
          { plannedDate: dto.plannedDate, replannedDate: dto.replannedDate },
          user.id,
        );
      if (dto.actualDate !== undefined && dto.actualDate !== row.actual_date) {
        if (
          dto.actualDate &&
          !['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(row.state)
        )
          throw new BusinessException(
            CommonErrorCodes.VALIDATION_FAILED,
            'A data real só existe depois da aprovação interna.',
          );
        await manager.query(
          `UPDATE activities SET actual_date = $2, updated_at = now(), updated_by = $3 WHERE id = $1`,
          [id, dto.actualDate, user.id],
        );
        await manager.query(
          `INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, data, created_by)
           VALUES ($1, $2, $3, $4, 'DATES', $5, 'ACTUAL', $6, $7)`,
          [
            id,
            row.project_id,
            row.site_id,
            row.partner_id,
            row.revision,
            { actual: [row.actual_date, dto.actualDate] },
            user.id,
          ],
        );
      }
      await this.audit.record(
        'activity.update',
        'activity',
        id,
        { fields: Object.keys(dto) },
        manager,
      );
    });
    await this.notifications.flush(outbox);
    return this.get(id, user);
  }
}
