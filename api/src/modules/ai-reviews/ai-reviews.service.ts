import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
} from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import {
  ActivityState,
  AiReviewStatus,
  OPEN_STATES,
  revisionLabel,
} from '../pipeline/pipeline.rules';
import { AiFindingView, AiReviewView, WaiveAiReviewDto } from './dto/ai-review.dto';

/** A request still queued or processing after this long is failed (TIMEOUT) on the next read. */
export const AI_REVIEW_TIMEOUT_MINUTES = 30;

/** A failed review is retried only while the task is still open for its first delivery. */
const RETRY_STATES: readonly ActivityState[] = OPEN_STATES;

/** Outputs of a previous analysis, cleared when the row goes back to the queue. */
const CLEAR_OUTPUTS_SQL = `summary = NULL, scope_partial = false, scope_snapshot = NULL, model = NULL,
                  input_tokens = NULL, output_tokens = NULL, auto_delivered = false, premises_file_ids = '{}'`;

/** Findings of a previous analysis: a re-queued review starts with none. */
async function clearFindings(manager: EntityManager, aiReviewId: string) {
  await manager.query(`DELETE FROM ai_review_findings WHERE ai_review_id = $1`, [aiReviewId]);
}

interface TaskRow {
  id: string;
  state: ActivityState;
  project_id: string;
  partner_id: string | null;
  revision: number;
  code: string;
  /** File extensions the activity type's pre-review reads (`deliverable_types.ai_file_extensions`). */
  extensions: string[];
  required: boolean;
  recalled: boolean;
}

interface ReviewRow {
  id: string;
  status: AiReviewStatus;
  error_code: string | null;
  requested_at: Date;
  finished_at: Date | null;
  auto_delivered: boolean;
  scope_partial: boolean;
  summary: string | null;
  file_id: string | null;
  file_name: string | null;
}

/**
 * AI pre-review of a task's first delivery: the request (once per task), the admin's retry and
 * waiver, and the timeout applied on read. The analysis itself runs in the analysis service.
 */
@Injectable()
export class AiReviewsService {
  /**
   * The first delivery was taken back by the executor (RECALL) before any review decision (alias
   * `a`): delivering again counts as the first delivery for the pre-review (decision I113).
   */
  static readonly recalledSql = `(EXISTS (SELECT 1 FROM activity_events ev
        WHERE ev.activity_id = a.id AND ev.kind = 'STATE' AND ev.action = 'RECALL')
      AND NOT EXISTS (SELECT 1 FROM reviews rv WHERE rv.activity_id = a.id))`;

  /**
   * Latest ready delivery file of the current revision with an analysed extension (aliases `a`,
   * `dt`): the SQL twin of `eligibleFile`.
   */
  static readonly eligibleFileIdSql = `(SELECT f.id FROM files f
        WHERE f.activity_id = a.id AND f.revision = a.revision AND f.kind = 'SUBMISSION'
          AND f.status = 'READY' AND f.deleted_at IS NULL AND f.extension = ANY(dt.ai_file_extensions)
        ORDER BY f.uploaded_at DESC NULLS LAST, f.created_at DESC, f.id DESC
        LIMIT 1)`;

  /**
   * A done pre-review that no longer covers the delivery (aliases `a`, `dt`, `ar`): after a
   * recall, the analysed file was removed or a newer one was uploaded.
   */
  static readonly staleSql = `(ar.status = 'DONE' AND ${AiReviewsService.recalledSql}
      AND ar.file_id IS DISTINCT FROM ${AiReviewsService.eligibleFileIdSql})`;

  /**
   * Whether the task needs the pre-review before delivering (aliases: `a` activities,
   * `pd` project_deliverables, `dt` deliverable_types). Only before the first delivery (or a recalled
   * one, see `recalledSql`), with the
   * flag on in the project's pipeline, premises uploaded and an analysed (AI capable) activity type.
   */
  static readonly isRequiredSql = `(pd.ai_review_enabled
      AND (a.first_delivered_at IS NULL OR ${AiReviewsService.recalledSql})
      AND a.project_id IN (SELECT fp.project_id FROM files fp WHERE fp.kind = 'PREMISES'
                             AND fp.status = 'READY' AND fp.deleted_at IS NULL)
      AND dt.ai_review_capable)`;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The task as the user may reach it (partners: own company only; anything else is 404). */
  private async task(manager: EntityManager, id: string, user: ClsUser, lock = false) {
    const params: unknown[] = [id];
    const where = ['a.id = $1', 'a.deleted_at IS NULL'];
    if (user.role === UserRole.PARTNER)
      where.push(`a.partner_id = $${params.push(user.partnerId)}`, 'pr.active = true');
    const rows: TaskRow[] = await manager.query(
      `SELECT a.id, a.state, a.project_id, a.partner_id, a.revision, dt.code,
              dt.ai_file_extensions AS extensions,
              ${AiReviewsService.isRequiredSql} AS required,
              ${AiReviewsService.recalledSql} AS recalled
         FROM activities a
         JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
         JOIN projects pr ON pr.id = a.project_id
         JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE ${where.join(' AND ')}
        ${lock ? 'FOR UPDATE OF a' : ''}`,
      params,
    );
    if (!rows[0]) throw new ResourceNotFoundException('Atividade');
    return rows[0];
  }

  /**
   * Latest ready delivery file of the current revision (by completion time, `uploaded_at`: a long
   * upload started first may finish last) with an analysed extension (also read by
   * the analysis service: the automatic delivery only happens if it is still the analysed file).
   */
  async eligibleFile(
    manager: EntityManager,
    task: Pick<TaskRow, 'id' | 'revision' | 'extensions'>,
  ) {
    const extensions = task.extensions ?? [];
    if (!extensions.length) return null;
    const rows: { id: string; display_name: string }[] = await manager.query(
      `SELECT f.id, f.display_name FROM files f
        WHERE f.activity_id = $1 AND f.revision = $2 AND f.kind = 'SUBMISSION' AND f.status = 'READY'
          AND f.deleted_at IS NULL AND f.extension = ANY($3)
        ORDER BY f.uploaded_at DESC NULLS LAST, f.created_at DESC, f.id DESC
        LIMIT 1`,
      [task.id, task.revision, extensions],
    );
    return rows[0] ?? null;
  }

  private async reviewOf(manager: EntityManager, activityId: string, lock = false) {
    const rows: ReviewRow[] = await manager.query(
      `SELECT ar.id, ar.status, ar.error_code, ar.requested_at, ar.finished_at, ar.auto_delivered,
              ar.scope_partial, ar.summary, ar.file_id, f.display_name AS file_name
         FROM ai_reviews ar
         LEFT JOIN files f ON f.id = ar.file_id
        WHERE ar.activity_id = $1
        ${lock ? 'FOR UPDATE OF ar' : ''}`,
      [activityId],
    );
    return rows[0] ?? null;
  }

  /** The executor of the task reads the findings; the admin and the PMO only the status. */
  private async render(task: TaskRow, user: ClsUser): Promise<AiReviewView> {
    const [review, eligible] = await Promise.all([
      this.reviewOf(this.ds.manager, task.id),
      this.eligibleFile(this.ds.manager, task),
    ]);
    const eligibleFileName = eligible?.display_name ?? null;
    if (!review) return { required: task.required, status: null, eligibleFileName };
    const view: AiReviewView = {
      required: task.required,
      status: review.status,
      errorCode: review.error_code,
      requestedAt: review.requested_at,
      finishedAt: review.finished_at,
      autoDelivered: review.auto_delivered,
      scopePartial: review.scope_partial,
      eligibleFileName,
      fileName: review.file_name,
      stale: isStale(review, task, eligible),
    };
    const owner =
      user.role === UserRole.PARTNER && !!user.partnerId && user.partnerId === task.partner_id;
    if (!owner) return view;
    const findings: AiFindingView[] = await this.ds.query(
      `SELECT severity, section, location, problem, premise, suggestion FROM ai_review_findings
        WHERE ai_review_id = $1 AND deleted_at IS NULL
        ORDER BY position, id`,
      [review.id],
    );
    return { ...view, summary: review.summary, findings };
  }

  async view(id: string, user: ClsUser): Promise<AiReviewView> {
    const task = await this.task(this.ds.manager, id, user);
    // The timeout is applied on read: it does not depend on the analysis service being up.
    await this.expire(id);
    return this.render(task, user);
  }

  /**
   * Fails (TIMEOUT) the requests queued or processing for too long, all of them or the given
   * task's, and tells the admins (e-mails go to `outbox`, sent by the caller after commit).
   */
  async expireStale(manager: EntityManager, activityId?: string, outbox?: Outbox): Promise<number> {
    const params: unknown[] = [];
    const only = activityId ? `AND activity_id = $${params.push(activityId)}` : '';
    const rows: {
      id: string;
      activity_id: string;
      attempts: number;
      site_code: string;
      deliverable_name: string;
      revision: number;
    }[] = await manager.query(
      `WITH expired AS (
           UPDATE ai_reviews
              SET status = 'FAILED', error_code = 'TIMEOUT', finished_at = now(), locked_until = NULL,
                  next_attempt_at = NULL, updated_at = now()
            WHERE status IN ('QUEUED','PROCESSING') AND deleted_at IS NULL
              AND requested_at < now() - interval '${AI_REVIEW_TIMEOUT_MINUTES} minutes' ${only}
           RETURNING id, activity_id, attempts
         )
         SELECT e.id, e.activity_id, e.attempts, s.site_code, dt.name AS deliverable_name, a.revision
           FROM expired e
           JOIN activities a ON a.id = e.activity_id
           JOIN sites s ON s.id = a.site_id
           JOIN deliverable_types dt ON dt.id = a.deliverable_type_id`,
      params,
    );
    for (const r of rows) {
      // Every status change is audited (spec §7), the timeout included.
      await this.audit.record(
        'ai_review.timeout',
        'activity',
        r.activity_id,
        { aiReviewId: r.id, attempts: r.attempts, errorCode: 'TIMEOUT' },
        manager,
      );
      await this.notifications.notifyAdmins(
        manager,
        {
          kind: 'AI_REVIEW_FAILED',
          title: 'Pré-revisão da IA falhou',
          body: `${r.site_code} · ${r.deliverable_name} (${revisionLabel(r.revision)}): a análise passou de ${AI_REVIEW_TIMEOUT_MINUTES} minutos sem resposta. Tente de novo ou libere a entrega sem pré-revisão.`,
          link: `/admin/atividades/${r.activity_id}`,
        },
        outbox,
      );
    }
    return rows.length;
  }

  /** expireStale in its own transaction (kept even if what follows fails), e-mails after commit. */
  async expire(activityId?: string): Promise<number> {
    const outbox: Outbox = [];
    const n = await withTransaction(this.ds, (manager) =>
      this.expireStale(manager, activityId, outbox),
    );
    await this.notifications.flush(outbox);
    return n;
  }

  /**
   * The executor (or the admin on its behalf) asks for the analysis: once per task. A request
   * failed because of the file (FILE_UNREADABLE) is asked again on the same row, with the new file.
   */
  async request(id: string, user: ClsUser, note: string | null = null): Promise<AiReviewView> {
    // Only who delivers leaves a note: an admin asking on the executor's behalf does not.
    const deliveryNote = user.role === UserRole.PARTNER ? note : null;
    const task = await withTransaction(this.ds, async (manager) => {
      // The task lock serialises concurrent requests; the unique index is the last defense.
      const t = await this.task(manager, id, user, true);
      const existing = await this.reviewOf(manager, id, true);
      const file = await this.eligibleFile(manager, t);
      // Asked again on the same row: the file could not be read, or (after a recall) it was swapped.
      const reopen =
        (existing?.status === 'FAILED' && existing.error_code === 'FILE_UNREADABLE') ||
        (!!existing && isStale(existing, t, file));
      if (existing && !reopen) throw alreadyUsed();
      if (!t.required)
        throw new BusinessException(
          CommonErrorCodes.AI_REVIEW_NOT_REQUIRED,
          'Esta tarefa não passa pela pré-revisão da IA.',
        );
      if (!file)
        throw new BusinessException(
          CommonErrorCodes.AI_REVIEW_FILE_MISSING,
          `Envie o arquivo da revisão atual (${t.extensions.map((e) => `.${e}`).join(' ou ')}) antes de pedir a pré-revisão da IA.`,
        );
      let reviewId: string;
      if (existing && reopen) {
        // Without a new note, the one the same executor already wrote is kept.
        await manager.query(
          `UPDATE ai_reviews
              SET status = 'QUEUED', file_id = $2, revision = $3, attempts = 0, error_code = NULL,
                  requested_by = $4, requested_at = now(), started_at = NULL, finished_at = NULL,
                  locked_until = NULL, next_attempt_at = NULL, ${CLEAR_OUTPUTS_SQL},
                  partner_id = $5, company_id = (SELECT company_id FROM partners WHERE id = $5),
                  delivery_note = COALESCE($6, CASE WHEN partner_id = $5 THEN delivery_note END),
                  updated_at = now(), updated_by = $4
            WHERE id = $1`,
          [existing.id, file.id, t.revision, user.id, t.partner_id, deliveryNote],
        );
        await clearFindings(manager, existing.id);
        reviewId = existing.id;
      } else {
        const rows: { id: string }[] = await manager.query(
          `INSERT INTO ai_reviews (activity_id, file_id, revision, status, attempts, requested_by, requested_at,
                                   partner_id, company_id, delivery_note, created_by, updated_by)
           VALUES ($1, $2, $3, 'QUEUED', 0, $4, now(), $5,
                   (SELECT company_id FROM partners WHERE id = $5), $6, $4, $4)
           ON CONFLICT (activity_id) DO NOTHING
           RETURNING id`,
          [id, file.id, t.revision, user.id, t.partner_id, deliveryNote],
        );
        if (!rows[0]) throw alreadyUsed();
        reviewId = rows[0].id;
      }
      await this.audit.record(
        'ai_review.request',
        'activity',
        id,
        { aiReviewId: reviewId, fileId: file.id, revision: t.revision, reopened: reopen },
        manager,
      );
      return t;
    });
    return this.render(task, user);
  }

  /** Admin: a failed analysis goes back to the queue (same row, attempts and clock reset). */
  async retry(id: string, user: ClsUser): Promise<AiReviewView> {
    const task = await withTransaction(this.ds, async (manager) => {
      const t = await this.task(manager, id, user, true);
      const existing = await this.reviewOf(manager, id, true);
      if (existing?.status !== 'FAILED')
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          'Só uma pré-revisão que falhou pode ser tentada de novo.',
        );
      // Not worth a paid analysis when nothing waits for it any more.
      if (!t.required)
        throw new BusinessException(
          CommonErrorCodes.AI_REVIEW_NOT_REQUIRED,
          'Esta tarefa não exige mais a pré-revisão da IA: não há o que tentar de novo.',
        );
      if (!RETRY_STATES.includes(t.state))
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          'A pré-revisão só pode ser tentada de novo com a tarefa aberta (aguardando liberação, a fazer ou em execução).',
        );
      await manager.query(
        `UPDATE ai_reviews
            SET status = 'QUEUED', attempts = 0, error_code = NULL, requested_at = now(),
                started_at = NULL, finished_at = NULL, locked_until = NULL, next_attempt_at = NULL,
                ${CLEAR_OUTPUTS_SQL}, updated_at = now(), updated_by = $2
          WHERE id = $1`,
        [existing.id, user.id],
      );
      await clearFindings(manager, existing.id);
      await this.audit.record(
        'ai_review.retry',
        'activity',
        id,
        { aiReviewId: existing.id, errorCode: existing.error_code },
        manager,
      );
      return t;
    });
    return this.render(task, user);
  }

  /** Admin: releases the delivery without the pre-review (reason required, audited). */
  async waive(id: string, dto: WaiveAiReviewDto, user: ClsUser): Promise<AiReviewView> {
    const task = await withTransaction(this.ds, async (manager) => {
      const t = await this.task(manager, id, user, true);
      const existing = await this.reviewOf(manager, id, true);
      // A done review that no longer covers the delivery (swapped after a recall) can be waived.
      const stale = !!existing && isStale(existing, t, await this.eligibleFile(manager, t));
      if ((existing?.status === 'DONE' && !stale) || existing?.status === 'WAIVED')
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          existing.status === 'DONE'
            ? 'A pré-revisão da IA já foi concluída: não há o que liberar.'
            : 'A entrega já foi liberada sem pré-revisão.',
        );
      let reviewId: string;
      if (existing) {
        await manager.query(
          `UPDATE ai_reviews
              SET status = 'WAIVED', waived_by = $2, waived_reason = $3,
                  finished_at = COALESCE(finished_at, now()), locked_until = NULL, next_attempt_at = NULL,
                  updated_at = now(), updated_by = $2
            WHERE id = $1`,
          [existing.id, user.id, dto.reason],
        );
        reviewId = existing.id;
      } else {
        if (!t.required)
          throw new BusinessException(
            CommonErrorCodes.AI_REVIEW_NOT_REQUIRED,
            'Esta tarefa não passa pela pré-revisão da IA.',
          );
        const file = await this.eligibleFile(manager, t);
        const rows: { id: string }[] = await manager.query(
          `INSERT INTO ai_reviews (activity_id, file_id, revision, status, attempts, requested_by, requested_at,
                                   finished_at, waived_by, waived_reason, partner_id, company_id,
                                   created_by, updated_by)
           VALUES ($1, $2, $3, 'WAIVED', 0, $4, now(), now(), $4, $5, $6,
                   (SELECT company_id FROM partners WHERE id = $6), $4, $4)
           ON CONFLICT (activity_id) DO NOTHING
           RETURNING id`,
          [id, file?.id ?? null, t.revision, user.id, dto.reason, t.partner_id],
        );
        if (!rows[0]) throw alreadyUsed();
        reviewId = rows[0].id;
      }
      await this.audit.record(
        'ai_review.waive',
        'activity',
        id,
        { aiReviewId: reviewId, from: existing?.status ?? null, reason: dto.reason },
        manager,
      );
      return t;
    });
    return this.render(task, user);
  }
}

/** Same rule as `AiReviewsService.staleSql`. */
function isStale(
  review: Pick<ReviewRow, 'status' | 'file_id'>,
  task: Pick<TaskRow, 'recalled'>,
  eligible: { id: string } | null,
): boolean {
  return review.status === 'DONE' && task.recalled && review.file_id !== (eligible?.id ?? null);
}

function alreadyUsed() {
  return new ConflictException(
    CommonErrorCodes.AI_REVIEW_ALREADY_USED,
    'A pré-revisão da IA desta tarefa já foi pedida. Só existe uma por documento.',
  );
}
