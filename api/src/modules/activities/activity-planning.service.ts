import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException } from '../../common/exceptions';
import { NotificationsService, Outbox, taskLines } from '../notifications/notifications.service';
import { FLOW_EDITABLE_STATES, FlowStatus } from '../pipeline/pipeline.rules';
import { PipelineSyncService } from '../projects/pipeline-sync.service';
import { dueDateSql, OPEN_STATES_SQL } from './activity.sql';

export interface PlanningScope {
  siteIds: string[];
  /** Limit to one deliverable of the pipeline (null = every deliverable of the sites). */
  projectDeliverableId?: string | null;
}

/**
 * Admin planning over many activities at once (assignment and planned dates), with history.
 * Runs inside the caller's transaction, set-based.
 */
@Injectable()
export class ActivityPlanningService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly sync: PipelineSyncService,
  ) {}

  /** Activity ids of a scope (sites, optionally one step of the pipeline). */
  async activityIds(manager: EntityManager, scope: PlanningScope): Promise<string[]> {
    const rows: { id: string }[] = await manager.query(
      `SELECT id FROM activities WHERE site_id = ANY($1) AND deleted_at IS NULL
          AND ($2::uuid IS NULL OR project_deliverable_id = $2)`,
      [scope.siteIds, scope.projectDeliverableId ?? null],
    );
    return rows.map((r) => r.id);
  }

  /**
   * Manual delivery release (parallel work): steps not yet released and not delivered. The executor
   * is told in-app. In a project that waits for the client's approval nothing is released by hand
   * (counted as skipped). Returns how many were released.
   */
  async release(manager: EntityManager, activityIds: string[], actorId: string) {
    if (!activityIds.length) return { updated: 0, skipped: 0 };
    const rows: {
      id: string;
      site_id: string;
      partner_id: string | null;
      site_code: string;
      name: string;
    }[] = await manager.query(
      `WITH upd AS (
           UPDATE activities a
              SET delivery_released_at = now(), delivery_release_source = 'MANUAL', updated_at = now(), updated_by = $2
            WHERE a.id = ANY($1) AND a.deleted_at IS NULL AND a.delivery_released_at IS NULL
              AND a.state IN ${OPEN_STATES_SQL}
              AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = a.project_id
                                 AND p.dependency_trigger = 'CLIENT_APPROVAL')
           RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, a.deliverable_type_id
         ), ev AS (
           INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, created_by)
           SELECT id, project_id, site_id, partner_id, 'RELEASE', revision, 'MANUAL', $2 FROM upd
         )
         SELECT upd.id, upd.site_id, upd.partner_id, s.site_code, dt.name
           FROM upd JOIN sites s ON s.id = upd.site_id JOIN deliverable_types dt ON dt.id = upd.deliverable_type_id`,
      [activityIds, actorId],
    );
    const byPartner = new Map<string, typeof rows>();
    for (const r of rows)
      if (r.partner_id) byPartner.set(r.partner_id, [...(byPartner.get(r.partner_id) ?? []), r]);
    for (const [partnerId, list] of byPartner)
      await this.notifications.notifyPartner(manager, partnerId, {
        kind: 'RELEASED',
        title: list.length === 1 ? 'Entrega liberada' : `${list.length} entregas liberadas`,
        body:
          list.length === 1
            ? `${list[0].site_code} · ${list[0].name}: você já pode entregar.`
            : 'Você já pode entregar estes documentos.',
        link: list.length === 1 ? `/parceiro/atividades/${list[0].id}` : '/parceiro',
      });
    await this.sync.syncSites(manager, [...new Set(rows.map((r) => r.site_id))], actorId);
    return { updated: rows.length, skipped: activityIds.length - rows.length };
  }

  /**
   * Board: sets a released step aside (A fazer → On hold) or brings it back. On hold no deadline
   * runs: the automatic one is cleared and starts over when the step returns to A fazer; a date
   * typed by the admin is kept.
   */
  async setHold(manager: EntityManager, activityId: string, hold: boolean, actorId: string) {
    const [from, to] = hold ? ['TODO', 'ON_HOLD'] : ['ON_HOLD', 'TODO'];
    const rows: { site_id: string }[] = await manager.query(
      `WITH upd AS (
         UPDATE activities a
            SET state = $3::text::activity_state, board_column_id = NULL, available_at = NULL, sla_due_date = NULL,
                planned_date = CASE WHEN a.planned_date = a.sla_due_date THEN NULL ELSE a.planned_date END,
                updated_at = now(), updated_by = $4
          WHERE a.id = $1 AND a.state = $2::text::activity_state AND a.deleted_at IS NULL
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision
       ), ev AS (
         INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, from_state, to_state, revision, action,
                                      data, created_by, created_at)
         SELECT id, project_id, site_id, partner_id, 'STATE', $2::text::activity_event_from_state, $3::text::activity_event_to_state,
                revision, $5, '{"source":"ADMIN_MOVE"}'::jsonb, $4, clock_timestamp() FROM upd
       )
       SELECT site_id FROM upd`,
      [activityId, from, to, actorId, hold ? 'HOLD' : 'UNHOLD'],
    );
    await this.sync.syncSites(
      manager,
      rows.map((r) => r.site_id),
      actorId,
    );
  }

  /**
   * Site flow: marks steps as done before Rollup or not applicable, or puts them back in the flow.
   * Only steps without any delivery change; the others are counted as skipped.
   */
  async applyFlow(
    manager: EntityManager,
    activityIds: string[],
    status: FlowStatus,
    actorId: string | null,
  ) {
    if (!activityIds.length) return { updated: 0, skipped: 0 };
    const target = status === 'ACTIVE' ? 'BLOCKED' : status;
    const editable = FLOW_EDITABLE_STATES.map((st) => `'${st}'`).join(',');
    const rows: { id: string; site_id: string }[] = await manager.query(
      `WITH cur AS (
         SELECT id, state::text AS old_state FROM activities
          WHERE id = ANY($1) AND deleted_at IS NULL AND first_delivered_at IS NULL
            AND state IN (${editable})
            AND (CASE WHEN $2 = 'BLOCKED' THEN state IN ('PRE_COMPLETED','NOT_APPLICABLE') ELSE state::text <> $2 END)
          FOR UPDATE
       ), upd AS (
         UPDATE activities a
            SET state = $2::activity_state, board_column_id = NULL,
                -- Leaving the flow stops every clock; back in the flow the release is recomputed.
                delivery_released_at = NULL, delivery_release_source = NULL,
                available_at = NULL, sla_due_date = NULL,
                planned_date = CASE WHEN a.planned_date = a.sla_due_date THEN NULL ELSE a.planned_date END,
                updated_at = now(), updated_by = $3
           FROM cur WHERE a.id = cur.id
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, cur.old_state
       ), ev AS (
         INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, from_state, to_state, revision, action, created_by)
         SELECT id, project_id, site_id, partner_id, 'FLOW', old_state::activity_event_from_state,
                $2::activity_event_to_state, revision, $4, $3 FROM upd
       )
       SELECT id, site_id FROM upd`,
      [activityIds, target, actorId, status],
    );
    await this.sync.syncSites(manager, [...new Set(rows.map((r) => r.site_id))], actorId);
    return { updated: rows.length, skipped: activityIds.length - rows.length };
  }

  /**
   * Sets (or clears) the executor of tasks. Tasks are created without one and assigned later;
   * only steps not delivered yet can change hands. The executor is told in-app.
   * Scope: sites (optionally one step) or explicit task ids (selection on the board).
   * `notify: false` when the caller tells the executor in a notice of its own.
   */
  async assignPartner(
    manager: EntityManager,
    scope: PlanningScope | { activityIds: string[] },
    partnerId: string | null,
    actorId: string | null,
    outbox?: Outbox,
    notify = true,
  ) {
    if (partnerId) {
      const rows: { active: boolean }[] = await manager.query(
        `SELECT active FROM partners WHERE id = $1 AND deleted_at IS NULL`,
        [partnerId],
      );
      if (!rows.length)
        throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Executor não encontrado.');
      if (!rows[0].active)
        throw new BusinessException(
          CommonErrorCodes.PARTNER_INACTIVE,
          'Este executor está inativo.',
        );
    }
    const ids = 'activityIds' in scope ? scope.activityIds : await this.activityIds(manager, scope);
    if (!ids.length) return { updated: 0, skipped: 0, total: 0 };
    const updated: { activity_id: string }[] = await manager.query(
      `WITH before AS (
         SELECT id, partner_id FROM activities
          WHERE id = ANY($1) AND deleted_at IS NULL
            AND state IN ${OPEN_STATES_SQL}
            AND partner_id IS DISTINCT FROM $2::uuid
          ORDER BY id
          FOR UPDATE
       ), changed AS (
         UPDATE activities a SET partner_id = $2, updated_at = now(), updated_by = $3
           FROM before b
          WHERE a.id = b.id
         RETURNING a.id, a.project_id, a.site_id, a.revision, b.partner_id AS previous
       )
       INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, data, created_by)
       SELECT id, project_id, site_id, $2, 'ASSIGN', revision, 'ASSIGN',
              jsonb_build_object('from', previous, 'to', $2::uuid), $3
         FROM changed
       RETURNING activity_id`,
      [ids, partnerId, actorId],
    );
    const changed = updated.length;
    if (partnerId && changed && notify)
      await this.notifyAssigned(
        manager,
        partnerId,
        updated.map((r) => r.activity_id),
        outbox,
      );
    const locked: { n: number }[] = await manager.query(
      `SELECT COUNT(*)::int AS n FROM activities
        WHERE id = ANY($1) AND deleted_at IS NULL AND state NOT IN ${OPEN_STATES_SQL}`,
      [ids],
    );
    return { updated: changed, skipped: locked[0]?.n ?? 0, total: ids.length };
  }

  /**
   * Tells the executor which tasks are now theirs: site, document, project (its nickname when
   * confidential, as executors see it) and deadline, with a link straight to the task when it is one.
   */
  private async notifyAssigned(
    manager: EntityManager,
    partnerId: string,
    activityIds: string[],
    outbox?: Outbox,
  ) {
    const tasks: {
      id: string;
      site_code: string;
      deliverable: string;
      project: string;
      due: string | null;
      state: string;
      waits: boolean;
      client: boolean;
    }[] = await manager.query(
      `SELECT a.id, s.site_code, dt.name AS deliverable,
              CASE WHEN pr.confidential THEN pr.nickname ELSE pr.name END AS project,
              to_char(${dueDateSql()}, 'DD/MM/YYYY') AS due,
              a.state::text AS state, a.delivery_released_at IS NULL AS waits,
              pr.dependency_trigger = 'CLIENT_APPROVAL' AS client
         FROM activities a
         JOIN projects pr ON pr.id = a.project_id
         JOIN sites s ON s.id = a.site_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE a.id = ANY($1)
        ORDER BY ${dueDateSql()} ASC NULLS LAST, s.site_code, dt.name`,
      [activityIds],
    );
    if (!tasks.length) return;
    const one = tasks.length === 1 ? tasks[0] : null;
    const lines = taskLines(
      one
        ? 'Uma nova tarefa foi atribuída a você para executar:'
        : `${tasks.length} novas tarefas foram atribuídas a você para executar:`,
      tasks,
      (t) =>
        [
          t.due ? `prazo ${t.due}` : 'sem prazo definido',
          t.waits
            ? t.client
              ? 'começa quando o cliente aprovar a etapa anterior'
              : 'começa quando a etapa anterior for aprovada'
            : t.state === 'ON_HOLD'
              ? 'em On hold: aguarde a equipe Rollup colocar em A fazer'
              : t.state === 'PENDING'
                ? 'em Pendência: parada até a equipe Rollup registrar a solução'
                : '',
        ]
          .filter(Boolean)
          .join(' · '),
    );
    await this.notifications.notifyPartner(
      manager,
      partnerId,
      {
        kind: 'ASSIGNED',
        title: one
          ? `Tarefa atribuída a você: ${one.site_code} · ${one.deliverable}`
          : `${tasks.length} tarefas atribuídas a você`,
        body: [...lines, 'Confira os prazos, o escopo e os anexos em Minhas atividades.'].join(
          '\n',
        ),
        link: one ? `/parceiro/atividades/${one.id}` : '/parceiro',
      },
      outbox,
    );
  }

  /**
   * Planned date of each task, one by one (spreadsheet, or while assigning), with history. Tasks
   * that already have that date are left alone. The caller checks the tasks belong to the project.
   * `openOnly`: a task delivered meanwhile keeps its date (assigning does not reach it either).
   */
  async setPlannedDates(
    manager: EntityManager,
    dates: { activityId: string; plannedDate: string }[],
    actorId: string,
    openOnly = false,
  ): Promise<string[]> {
    if (!dates.length) return [];
    const rows: { activity_id: string }[] = await manager.query(
      `WITH wanted AS (
         SELECT * FROM unnest($1::uuid[], $2::date[]) AS w(id, planned)
       ), before AS (
         SELECT a.id, a.planned_date, w.planned FROM activities a JOIN wanted w ON w.id = a.id
          WHERE a.deleted_at IS NULL AND a.planned_date IS DISTINCT FROM w.planned
            ${openOnly ? `AND a.state IN ${OPEN_STATES_SQL}` : ''}
          ORDER BY a.id
          FOR UPDATE OF a
       ), changed AS (
         UPDATE activities a SET planned_date = b.planned, updated_at = now(), updated_by = $3
           FROM before b
          WHERE a.id = b.id
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision,
                   b.planned_date AS old_planned, a.planned_date, a.replanned_date
       )
       INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, data, created_by)
       SELECT id, project_id, site_id, partner_id, 'DATES', revision, 'DATES',
              jsonb_build_object('planned', jsonb_build_array(old_planned, planned_date),
                                 'replanned', jsonb_build_array(replanned_date, replanned_date)), $3
         FROM changed
       RETURNING activity_id`,
      [dates.map((d) => d.activityId), dates.map((d) => d.plannedDate), actorId],
    );
    return rows.map((r) => r.activity_id);
  }

  /**
   * Tells the executor the new deadlines of tasks that were already theirs (an assignment tells the
   * others). A replanned date still rules the deadline, so those tasks have nothing new to tell.
   * Call it before the assignment, while the current executor is still the one of each task.
   */
  async notifyNewDates(
    manager: EntityManager,
    partnerId: string,
    activityIds: string[],
    outbox: Outbox,
  ) {
    if (!activityIds.length) return;
    const tasks: {
      id: string;
      site_code: string;
      deliverable: string;
      project: string;
      due: string;
    }[] = await manager.query(
      `SELECT a.id, s.site_code, dt.name AS deliverable,
              CASE WHEN pr.confidential THEN pr.nickname ELSE pr.name END AS project,
              to_char(${dueDateSql()}, 'DD/MM/YYYY') AS due
         FROM activities a
         JOIN projects pr ON pr.id = a.project_id
         JOIN sites s ON s.id = a.site_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE a.id = ANY($1) AND a.partner_id = $2 AND a.replanned_date IS NULL
        ORDER BY ${dueDateSql()}, s.site_code, dt.name`,
      [activityIds, partnerId],
    );
    if (!tasks.length) return;
    const one = tasks.length === 1 ? tasks[0] : null;
    await this.notifications.notifyPartner(
      manager,
      partnerId,
      {
        kind: 'DATES',
        title: one
          ? `Novo prazo: ${one.site_code} · ${one.deliverable}`
          : `Novo prazo em ${tasks.length} tarefas`,
        body: taskLines(
          one ? 'O prazo desta tarefa mudou:' : 'O prazo destas tarefas mudou:',
          tasks,
          (t) => `prazo ${t.due}`,
        )
          .join('\n')
          .trim(),
        link: one ? `/parceiro/atividades/${one.id}` : '/parceiro',
      },
      outbox,
    );
  }

  async setDates(
    manager: EntityManager,
    scope: PlanningScope,
    dates: { plannedDate?: string | null; replannedDate?: string | null },
    actorId: string | null,
  ) {
    const setPlanned = dates.plannedDate !== undefined;
    const setReplanned = dates.replannedDate !== undefined;
    if (!setPlanned && !setReplanned) return { updated: 0 };
    const rows: unknown[] = await manager.query(
      `WITH before AS (
         SELECT id, planned_date, replanned_date FROM activities
          WHERE site_id = ANY($1) AND deleted_at IS NULL AND ($2::uuid IS NULL OR project_deliverable_id = $2)
          FOR UPDATE
       ), changed AS (
         UPDATE activities a
            SET planned_date = CASE WHEN $3 THEN $4::date ELSE a.planned_date END,
                replanned_date = CASE WHEN $5 THEN $6::date ELSE a.replanned_date END,
                updated_at = now(), updated_by = $7
           FROM before b
          WHERE a.id = b.id
            AND (($3 AND a.planned_date IS DISTINCT FROM $4::date) OR ($5 AND a.replanned_date IS DISTINCT FROM $6::date))
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, b.planned_date AS old_planned,
                   b.replanned_date AS old_replanned, a.planned_date, a.replanned_date
       )
       INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, data, created_by)
       SELECT id, project_id, site_id, partner_id, 'DATES', revision, 'DATES',
              jsonb_build_object('planned', jsonb_build_array(old_planned, planned_date),
                                 'replanned', jsonb_build_array(old_replanned, replanned_date)), $7
         FROM changed
       RETURNING activity_id`,
      [
        scope.siteIds,
        scope.projectDeliverableId ?? null,
        setPlanned,
        dates.plannedDate ?? null,
        setReplanned,
        dates.replannedDate ?? null,
        actorId,
      ],
    );
    return { updated: rows.length };
  }
}
