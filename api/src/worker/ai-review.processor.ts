import Anthropic from '@anthropic-ai/sdk';
import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource, EntityManager } from 'typeorm';

import { AppClsStore, ClsUser, UserRole } from '../common/types/cls-user';
import { ActivitiesService } from '../modules/activities/activities.service';
import { isEarlierStepSql } from '../modules/activities/activity.sql';
import {
  callCostMicroUsd,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PRICES,
  normalizeTopicName,
  PriceTable,
  SPREADSHEET_EXTENSIONS,
  TokenUsage,
  UsagePart,
} from '../modules/ai-admin/ai-admin.rules';
import { AiReviewsService } from '../modules/ai-reviews/ai-reviews.service';
import { resolveTopicIds, topTopicNames } from '../modules/ai-reviews/ai-topics';
import {
  AiFindingSeverity,
  AiReviewFinding,
} from '../modules/ai-reviews/entities/ai-review-finding.entity';
import { AuditService } from '../modules/audit/audit.service';
import { FilesService, HANDED_ON_KINDS } from '../modules/files/files.service';
import { STORAGE_DRIVER, StorageDriver } from '../modules/files/storage/storage.driver';
import {
  NotificationInput,
  NotificationsService,
  Outbox,
} from '../modules/notifications/notifications.service';
import { ActivityState, revisionLabel, TransitionAction } from '../modules/pipeline/pipeline.rules';
import { withTransaction } from '../shared/helpers/transaction';
import { AiClient, AiReviewError, ReviewInput, ReviewResult } from './ai-client';
import { AttachmentSource, roomLeft, selectAttachmentsLazy } from './attachments';
import { CONVERSION_TIMEOUT_MS, FileUnreadableError, ReportConverter } from './report-converter';
import { buildScopeSheet } from './scope-sheet';

export const AI_CLIENT = Symbol('AI_CLIENT');
export const REPORT_CONVERTER = Symbol('REPORT_CONVERTER');

export type ProcessOutcome = 'idle' | 'done' | 'failed' | 'retry';

/** Automatic attempts per request; the wait before attempt n+1 is n² minutes (1, 4). */
export const AI_REVIEW_MAX_ATTEMPTS = 3;
/**
 * Lease of a claimed row: conversions (≤ 5 min in all) + AI call (≤ 17 min) with margin. The 30-minute
 * timeout (`AI_REVIEW_TIMEOUT_MINUTES`, counted from the request) still fails a stuck row.
 */
export const AI_REVIEW_LEASE_MINUTES = 25;
/** History text of the delivery made by the service (spec §6.6). */
export const AUTO_DELIVERY_REASON = 'Entregue automaticamente: pré-revisão da IA sem sugestões';

/** Input package files worth downloading (the others are ignored by `selectAttachments`). */
const ATTACHMENT_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'zip'];
/** Less than this left of the conversion time: an earlier step's spreadsheet is not even tried. */
const MIN_CONVERSION_MS = 30_000;

type FailureCode = 'FILE_UNREADABLE' | 'AI_ERROR' | 'INTERNAL';

/** A row claimed by this service. `lease` (started_at as text) tells this claim from a later one. */
interface Job {
  id: string;
  activity_id: string;
  file_id: string;
  attempts: number;
  requested_by: string;
  lease: string;
}

interface JobRow {
  project_id: string;
  site_id: string;
  code: string;
  deliverable_name: string;
  site_code: string;
  client_code: string;
  site_name: string | null;
  uf: string;
  city: string | null;
  latitude: string | null;
  longitude: string | null;
  tower_owner: string | null;
  scope_detail: string | null;
  scope_name: string | null;
  ai_review_capable: boolean;
  ai_file_extensions: string[];
  ai_report_sheets: string[];
  ai_document_description: string | null;
  extension: string | null;
  original_name: string | null;
  storage_key: string | null;
}

/** Model and prices in force for one analysis, read after the claim. */
export interface AiSettings {
  aiModel: string;
  prices: PriceTable;
}

/** Model and prices set by the admin (`app_settings`); the defaults when there is no row. */
export async function readAiSettings(ds: DataSource): Promise<AiSettings> {
  const rows: { ai_model: string | null; ai_prices: PriceTable | null }[] = await ds.query(
    `SELECT ai_model, ai_prices FROM app_settings WHERE id = 1`,
  );
  return {
    aiModel: rows[0]?.ai_model || DEFAULT_AI_MODEL,
    prices: rows[0]?.ai_prices ?? DEFAULT_AI_PRICES,
  };
}

interface Prepared {
  input: ReviewInput;
  scopeSnapshot: string;
  scopePartial: boolean;
  premisesFileIds: string[];
}

/** Total prompt tokens (input + cache writes + cache reads), as stored today. */
function inputTokens(result: ReviewResult): number {
  const u = result.usage;
  return u.inputTokens + u.cacheWriteTokens + u.cacheReadTokens;
}

type DeliveryOutcome = 'delivered' | 'not_released' | 'manual';

function isPdf(data: Buffer): boolean {
  return data.subarray(0, 1024).includes('%PDF-');
}

/** A condition of the automatic delivery failed under the task's row lock (nothing written). */
class AutoDeliveryRefused extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'AutoDeliveryRefused';
  }
}

function errorCodeOf(err: unknown): string | null {
  if (!(err instanceof HttpException)) return null;
  const body = err.getResponse();
  return typeof body === 'object' && body && 'errorCode' in body ? String(body.errorCode) : null;
}

/**
 * Errors that repeating the same call would not change (and would only pay for again): a refusal,
 * an output cut at max_tokens, an API 4xx other than timeout/conflict/rate limit.
 */
export function isDeterministicAiError(err: unknown): boolean {
  if (err instanceof AiReviewError) return err.reason === 'REFUSAL' || err.reason === 'MAX_TOKENS';
  if (err instanceof Anthropic.APIError) {
    const status = err.status;
    return (
      typeof status === 'number' &&
      status >= 400 &&
      status < 500 &&
      ![408, 409, 429].includes(status)
    );
  }
  return false;
}

/** For the logs: the kind of error only, never its text (it could quote the document). */
export function describeError(err: unknown): string {
  if (err instanceof AiReviewError) return `AiReviewError:${err.reason}`;
  if (err instanceof Anthropic.APIError) return `${err.name}:${err.status ?? 'network'}`;
  return err instanceof Error ? err.name : 'unknown';
}

/**
 * The analysis service's work: takes the oldest due request from the `ai_reviews` queue
 * (`FOR UPDATE SKIP LOCKED`), prepares the input (document → PDF, premises, input package, site
 * sheet), asks the AI and records the result. Zero suggestions → automatic delivery (§6.6).
 *
 * Every write of a result is guarded by `status = 'PROCESSING'` and this claim's lease: if the
 * admin waived the review (or it timed out) meanwhile, the result is discarded. Findings are only
 * written together with DONE; a failure persists nothing of the analysis.
 */
@Injectable()
export class AiReviewProcessor {
  private readonly logger = new Logger(AiReviewProcessor.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly aiReviews: AiReviewsService,
    private readonly activities: ActivitiesService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly cls: ClsService<AppClsStore>,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
    @Inject(AI_CLIENT) private readonly ai: AiClient,
    @Inject(REPORT_CONVERTER) private readonly converter: ReportConverter,
  ) {}

  /** Processes at most one request. `idle` = nothing due in the queue. */
  async processNext(): Promise<ProcessOutcome> {
    const job = await this.claim();
    if (!job) return 'idle';
    this.logger.log(`AI review ${job.id}: attempt ${job.attempts}`);

    let settings: AiSettings = { aiModel: DEFAULT_AI_MODEL, prices: DEFAULT_AI_PRICES };
    let prepared: Prepared;
    let result: ReviewResult;
    try {
      settings = await readAiSettings(this.ds);
      prepared = await this.prepare(job, settings.aiModel);
      // Waived or timed out during the preparation: do not pay for the AI call.
      if (!(await this.stillMine(job))) return this.discarded(job);
      result = await this.ai.review(prepared.input);
    } catch (err) {
      // A response that arrived but could not be used (refusal, cut output) was still paid for.
      if (err instanceof AiReviewError && err.usage)
        await this.recordUsage(job, err.model ?? settings.aiModel, err.usage, settings, err.parts);
      return this.fail(job, err);
    }
    // Paid regardless of the lease: a waived or timed out review is still billed.
    await this.recordUsage(job, result.model, result.usage, settings, result.parts);
    return this.complete(job, prepared, result);
  }

  /** Fails stale requests (TIMEOUT), then claims the oldest due one. */
  private async claim(): Promise<Job | null> {
    const { job, outbox } = await withTransaction(this.ds, async (manager) => {
      const outbox: Outbox = [];
      await this.aiReviews.expireStale(manager, undefined, outbox);
      const due: { id: string }[] = await manager.query(
        `SELECT id FROM ai_reviews
          WHERE status = 'QUEUED' AND deleted_at IS NULL
            AND (next_attempt_at IS NULL OR next_attempt_at <= now())
          ORDER BY requested_at, id
          LIMIT 1
          FOR UPDATE SKIP LOCKED`,
      );
      if (!due[0]) return { job: null, outbox };
      const claimed: Job[] = await manager.query(
        `WITH claimed AS (
           UPDATE ai_reviews
              SET status = 'PROCESSING', attempts = attempts + 1, started_at = now(),
                  locked_until = now() + interval '${AI_REVIEW_LEASE_MINUTES} minutes',
                  next_attempt_at = NULL, updated_at = now()
            WHERE id = $1
           RETURNING id, activity_id, file_id, attempts, requested_by, started_at::text AS lease
         )
         SELECT * FROM claimed`,
        [due[0].id],
      );
      return { job: claimed[0] ?? null, outbox };
    });
    await this.notifications.flush(outbox);
    return job;
  }

  /**
   * One ledger entry for one AI call that returned a response. Never fails the review: a failed
   * insert is logged (ids only) and the analysis goes on.
   */
  private async recordUsage(
    job: Job,
    model: string,
    usage: TokenUsage,
    settings: AiSettings,
    parts: UsagePart[] = [],
  ): Promise<void> {
    try {
      // Each attempt at its own model's price (a fallback mid-answer bills two models).
      const { cost, estimated } = callCostMicroUsd(
        parts.length ? parts : [{ model, usage }],
        settings.aiModel,
        settings.prices,
      );
      await this.ds.query(
        `INSERT INTO ai_usage_entries
           (ai_review_id, model, input_tokens, cache_write_tokens, cache_read_tokens,
            output_tokens, cost_micro_usd, price_estimated)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          job.id,
          model,
          usage.inputTokens,
          usage.cacheWriteTokens,
          usage.cacheReadTokens,
          usage.outputTokens,
          cost,
          estimated,
        ],
      );
    } catch (err) {
      this.logger.warn(`AI review ${job.id}: usage entry not recorded (${describeError(err)})`);
    }
  }

  /** Downloads and converts the document, gathers premises, input package and site sheet. */
  private async prepare(job: Job, model: string): Promise<Prepared> {
    const convertUntil = Date.now() + CONVERSION_TIMEOUT_MS;
    const rows: JobRow[] = await this.ds.query(
      `SELECT a.project_id, a.site_id, dt.code, dt.name AS deliverable_name,
              s.site_code, s.client_code, s.name AS site_name, s.uf, s.city, s.latitude, s.longitude,
              s.tower_owner, s.scope_detail, sc.name AS scope_name,
              dt.ai_review_capable, dt.ai_file_extensions, dt.ai_report_sheets,
              dt.ai_document_description, f.extension, f.original_name, f.storage_key
         FROM ai_reviews ar
         JOIN activities a ON a.id = ar.activity_id
         JOIN sites s ON s.id = a.site_id
         LEFT JOIN scopes sc ON sc.id = s.scope_id
         JOIN projects pr ON pr.id = a.project_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
         LEFT JOIN files f ON f.id = ar.file_id AND f.status = 'READY' AND f.deleted_at IS NULL
        WHERE ar.id = $1`,
      [job.id],
    );
    const row = rows[0];
    if (!row) throw new Error('AI review row not found');
    // The executor deleted the analysed file: they upload another one and ask again.
    if (!row.storage_key || !row.original_name)
      throw new FileUnreadableError('Analysed file is no longer available');
    // The admin turned the type off or narrowed its extensions after the request: nothing is paid
    // for. Off, the task no longer waits for the analysis; narrowed, the executor sends another file.
    const extension = (row.extension ?? '').toLowerCase();
    if (!row.ai_review_capable)
      throw new FileUnreadableError('The deliverable type no longer has the AI pre-review');
    if (!row.ai_file_extensions.includes(extension))
      throw new FileUnreadableError('The deliverable type no longer accepts this file type');

    const raw = await this.storage.getObject(row.storage_key);
    let pdf: Buffer;
    if ((SPREADSHEET_EXTENSIONS as readonly string[]).includes(extension)) {
      pdf = await this.converter.toPdf(raw, row.ai_report_sheets);
    } else if (extension === 'pdf') {
      if (!isPdf(raw)) throw new FileUnreadableError('Analysed file is not a PDF');
      pdf = raw;
    } else {
      throw new FileUnreadableError('Analysed file type is not supported');
    }

    const premises = await this.files.premisesOf(this.ds.manager, row.project_id);
    const premisesPdfs: { name: string; pdf: Buffer }[] = [];
    for (const p of premises)
      premisesPdfs.push({ name: p.originalName, pdf: await this.storage.getObject(p.storageKey) });

    const own = await selectAttachmentsLazy(await this.inputPackage(row.site_id, job));
    const previous = await selectAttachmentsLazy(
      await this.previousSteps(job, convertUntil),
      roomLeft(own),
    );

    // Confidential projects are analysed with the full site identification and scope detail
    // (controller ruling): only the notices hide the project.
    const sheet = buildScopeSheet({
      siteCode: row.site_code,
      clientCode: row.client_code,
      name: row.site_name,
      uf: row.uf,
      city: row.city,
      address: null, // sites have no address column
      latitude: row.latitude === null ? null : Number(row.latitude),
      longitude: row.longitude === null ? null : Number(row.longitude),
      towerOwner: row.tower_owner,
      scopeName: row.scope_name,
      scopeDetail: row.scope_detail,
    });

    return {
      input: {
        deliverableName: row.deliverable_name,
        document: { name: row.original_name, pdf },
        premises: premisesPdfs,
        attachments: [...own, ...previous],
        scopeSheet: sheet.text,
        model,
        documentDescription: row.ai_document_description ?? '',
        topics: await topTopicNames(this.ds.manager),
      },
      scopeSnapshot: sheet.text,
      scopePartial: sheet.partial,
      premisesFileIds: premises.map((p) => p.id),
    };
  }

  /**
   * Input package files the task sees (site-wide ones + the ones tied to this task), in upload
   * order, downloaded only while they can still be picked (`selectAttachmentsLazy`).
   */
  private async inputPackage(siteId: string, job: Job): Promise<AttachmentSource[]> {
    const files: { original_name: string; storage_key: string; size_bytes: string }[] =
      await this.ds.query(
        `SELECT original_name, storage_key, size_bytes FROM files
          WHERE site_id = $1 AND kind = 'INPUT_PACKAGE' AND status = 'READY' AND deleted_at IS NULL
            AND (activity_id IS NULL OR activity_id = $2) AND extension = ANY($3)
          ORDER BY uploaded_at NULLS LAST, created_at, id`,
        [siteId, job.activity_id, ATTACHMENT_EXTENSIONS],
      );
    return files.map((f) => ({
      name: f.original_name,
      size: Number(f.size_bytes),
      load: () => this.storage.getObject(f.storage_key),
    }));
  }

  /**
   * What the executor also receives from the earlier steps of the site: the latest delivered
   * revision and the task attachments, nearest step first. Of the spreadsheets, only the newest of
   * an analysed type, turned into PDF in the conversion time still left (`until`); one that cannot
   * be converted is left out — it is only reference, the review goes on without it.
   */
  private async previousSteps(job: Job, until: number): Promise<AttachmentSource[]> {
    const files: {
      task: string;
      step: string;
      kind: string;
      name: string;
      extension: string;
      storage_key: string;
      size_bytes: string;
      sheets: string[];
    }[] = await this.ds.query(
      `SELECT src.id AS task, dt.name AS step, f.kind, f.display_name AS name, f.extension,
              f.storage_key, f.size_bytes, dt.ai_report_sheets AS sheets
         FROM activities own
         JOIN activities src ON src.site_id = own.site_id
         JOIN project_deliverables spd ON spd.id = src.project_deliverable_id
         JOIN deliverable_types dt ON dt.id = src.deliverable_type_id
         JOIN files f ON f.activity_id = src.id AND f.status = 'READY' AND f.deleted_at IS NULL
        WHERE own.id = $1 AND ${isEarlierStepSql('src', 'own')} AND f.kind::text = ANY($2::text[])
          AND (f.extension = ANY($3)
            OR (f.kind = 'SUBMISSION' AND dt.ai_review_capable AND f.extension = ANY($4)))
          AND (f.kind <> 'SUBMISSION' OR f.revision = (
            SELECT max(l.revision) FROM files l
             WHERE l.activity_id = src.id AND l.kind = 'SUBMISSION' AND l.status = 'READY'
               AND l.deleted_at IS NULL))
        ORDER BY spd.position DESC, (f.kind = 'SUBMISSION') DESC, f.uploaded_at DESC, f.id`,
      [job.activity_id, HANDED_ON_KINDS, ATTACHMENT_EXTENSIONS, SPREADSHEET_EXTENSIONS],
    );
    const converted = new Set<string>();
    return files.flatMap((f): AttachmentSource[] => {
      const load = () => this.storage.getObject(f.storage_key);
      if (!(SPREADSHEET_EXTENSIONS as readonly string[]).includes(f.extension))
        return [{ name: f.name, step: f.step, size: Number(f.size_bytes), load }];
      if (converted.has(f.task)) return [];
      converted.add(f.task);
      return [
        {
          name: `${f.name}.pdf`,
          step: f.step,
          load: async () => {
            const left = until - Date.now();
            if (left < MIN_CONVERSION_MS) return Buffer.alloc(0);
            const raw = await load();
            try {
              return await this.converter.toPdf(raw, f.sheets, left);
            } catch (err) {
              this.logger.warn(
                `AI review ${job.id}: earlier step spreadsheet left out (${describeError(err)})`,
              );
              return Buffer.alloc(0);
            }
          },
        },
      ];
    });
  }

  /** The row is still this claim's (not waived, timed out or re-claimed meanwhile). */
  private async stillMine(job: Job): Promise<boolean> {
    const rows: unknown[] = await this.ds.query(
      `SELECT 1 FROM ai_reviews WHERE id = $1 AND status = 'PROCESSING' AND started_at = $2::timestamptz`,
      [job.id, job.lease],
    );
    return rows.length > 0;
  }

  /** Guarded update of this claim's row; false when the row is no longer ours. */
  private async updateMine(
    manager: EntityManager,
    job: Job,
    set: string,
    params: unknown[] = [],
  ): Promise<boolean> {
    const rows: unknown[] = await manager.query(
      `WITH u AS (
         UPDATE ai_reviews SET ${set}, locked_until = NULL, updated_at = now()
          WHERE id = $1 AND status = 'PROCESSING' AND started_at = $2::timestamptz
         RETURNING id
       )
       SELECT id FROM u`,
      [job.id, job.lease, ...params],
    );
    return rows.length > 0;
  }

  /** The admin acted on the row meanwhile: nothing is written, nobody is told. */
  private discarded(job: Job): ProcessOutcome {
    this.logger.log(`AI review ${job.id}: no longer processing, result discarded`);
    return 'done';
  }

  private async complete(
    job: Job,
    prepared: Prepared,
    result: ReviewResult,
  ): Promise<ProcessOutcome> {
    const { findings } = result.parsed;
    const outbox: Outbox = [];
    let written: boolean;
    try {
      written = await this.recordDone(job, prepared, result, outbox);
    } catch (err) {
      // The AI call is already paid: a result that cannot be recorded fails at once (INTERNAL,
      // guarded like every write) instead of staying PROCESSING until the timeout; the admin may
      // retry. No automatic retry: it would pay for the same analysis again.
      return this.fail(job, err, { final: true });
    }
    if (!written) return this.discarded(job);
    this.logger.log(
      `AI review ${job.id}: done, ${findings.length} finding(s), in=${inputTokens(result)} out=${result.usage.outputTokens}`,
    );
    await this.notifications.flush(outbox);
    if (findings.length) return 'done';
    return this.afterZeroFindings(job);
  }

  /** DONE + findings + audit + the executor's notice, in one transaction (false: not ours). */
  private recordDone(
    job: Job,
    prepared: Prepared,
    result: ReviewResult,
    outbox: Outbox,
  ): Promise<boolean> {
    const { findings, summary } = result.parsed;
    return withTransaction(this.ds, async (manager) => {
      outbox.length = 0;
      const ok = await this.updateMine(
        manager,
        job,
        `status = 'DONE', error_code = NULL, finished_at = now(), next_attempt_at = NULL,
         summary = $3, scope_snapshot = $4, scope_partial = $5, premises_file_ids = $6::uuid[],
         model = $7, input_tokens = $8, output_tokens = $9`,
        [
          summary,
          prepared.scopeSnapshot,
          prepared.scopePartial,
          prepared.premisesFileIds,
          result.model,
          inputTokens(result),
          result.usage.outputTokens,
        ],
      );
      if (!ok) return false;
      if (findings.length) {
        const topicIds = await resolveTopicIds(
          manager,
          findings.map((f) => f.topic),
        );
        await manager.getRepository(AiReviewFinding).insert(
          findings.map((f, i) => ({
            aiReviewId: job.id,
            position: i,
            severity: f.severity as AiFindingSeverity,
            section: f.section,
            location: f.location,
            problem: f.problem,
            premise: f.premise,
            suggestion: f.suggestion,
            topicId: topicIds.get(normalizeTopicName(f.topic)) ?? null,
          })),
        );
      }
      await this.audit.record(
        'ai_review.done',
        'activity',
        job.activity_id,
        {
          aiReviewId: job.id,
          attempts: job.attempts,
          findings: findings.length,
          model: result.model,
          inputTokens: inputTokens(result),
          outputTokens: result.usage.outputTokens,
        },
        manager,
      );
      if (findings.length) {
        const n = findings.length;
        await this.notifyExecutor(
          manager,
          job.activity_id,
          (what) =>
            `${what}: há ${n === 1 ? '1 sugestão' : `${n} sugestões`} da IA. Confira e corrija antes de entregar.`,
          outbox,
        );
      }
      return true;
    });
  }

  private async afterZeroFindings(job: Job): Promise<ProcessOutcome> {
    // Zero suggestions: the delivery is a separate step, after DONE is recorded (§6.6). Whatever
    // happens there, the executor still hears about the result.
    let delivery: DeliveryOutcome;
    try {
      delivery = await this.autoDeliver(job);
    } catch (err) {
      this.logger.warn(
        `AI review ${job.id}: automatic delivery check failed (${describeError(err)})`,
      );
      delivery = 'manual';
    }
    const body = (what: string) =>
      delivery === 'delivered'
        ? `${what}: Nenhuma sugestão — documento entregue automaticamente.`
        : delivery === 'not_released'
          ? `${what}: Nenhuma sugestão. Entregue quando a entrega for liberada.`
          : `${what}: Nenhuma sugestão. Entregue quando puder.`;
    const zeroOutbox: Outbox = [];
    try {
      await withTransaction(this.ds, async (manager) => {
        zeroOutbox.length = 0;
        if (delivery === 'delivered')
          await manager.query(
            `UPDATE ai_reviews SET auto_delivered = true, updated_at = now() WHERE id = $1`,
            [job.id],
          );
        await this.notifyExecutor(manager, job.activity_id, body, zeroOutbox);
      });
    } catch (err) {
      // Last resort: the notice alone (the flag is only a display detail).
      this.logger.warn(
        `AI review ${job.id}: zero-suggestion record failed (${describeError(err)})`,
      );
      zeroOutbox.length = 0;
      await withTransaction(this.ds, (manager) =>
        this.notifyExecutor(manager, job.activity_id, body, zeroOutbox),
      ).catch((e: unknown) =>
        this.logger.error(`AI review ${job.id}: executor notice failed (${describeError(e)})`),
      );
    }
    await this.notifications.flush(zeroOutbox);
    return 'done';
  }

  /**
   * Delivers on the executor's behalf, through the same rule and row lock as a manual delivery,
   * only if: the task is in progress; whoever asked is a PARTNER of the task's current executor;
   * the analysed file is still the task's eligible file. The executor and the file are checked
   * again inside the delivery's transaction, under the task's row lock (a file upload or a
   * reassignment takes the same lock). Any refusal → the executor delivers by hand
   * (`not_released` when the step is still waiting for the previous one). Throws only when its
   * own reads fail.
   */
  private async autoDeliver(job: Job): Promise<DeliveryOutcome> {
    const rows: {
      state: ActivityState;
      email: string;
      name: string;
      role: UserRole;
      user_partner_id: string | null;
      user_ok: boolean;
      note: string | null;
    }[] = await this.ds.query(
      `SELECT a.state, u.email, u.name, u.role, u.partner_id AS user_partner_id,
              (u.active AND u.deleted_at IS NULL) AS user_ok, ar.delivery_note AS note
         FROM activities a
         JOIN ai_reviews ar ON ar.activity_id = a.id
         JOIN users u ON u.id = $2
        WHERE a.id = $1 AND a.deleted_at IS NULL`,
      [job.activity_id, job.requested_by],
    );
    const t = rows[0];
    // Requested by the admin on the executor's behalf: the executor delivers by hand.
    if (!t || t.state !== ActivityState.IN_PROGRESS) return 'manual';
    if (t.role !== UserRole.PARTNER || !t.user_ok || !t.user_partner_id) return 'manual';

    const user: ClsUser = {
      id: job.requested_by,
      email: t.email,
      name: t.name,
      role: UserRole.PARTNER,
      partnerId: t.user_partner_id,
    };
    const precondition = async (manager: EntityManager) => {
      const [a]: { partner_id: string | null; revision: number; extensions: string[] }[] =
        await manager.query(
          `SELECT a.partner_id, a.revision, dt.ai_file_extensions AS extensions FROM activities a
             JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
            WHERE a.id = $1`,
          [job.activity_id],
        );
      if (!a || a.partner_id !== user.partnerId) throw new AutoDeliveryRefused('executor changed');
      const eligible = await this.aiReviews.eligibleFile(manager, {
        id: job.activity_id,
        revision: a.revision,
        extensions: a.extensions,
      });
      if (eligible?.id !== job.file_id) throw new AutoDeliveryRefused('another file uploaded');
    };
    try {
      // The executor is the actor (history, audit, created_by), the AI review the origin.
      await this.cls.run(async () => {
        this.cls.set('user', user);
        await this.activities.transition(
          job.activity_id,
          {
            action: TransitionAction.DELIVER,
            expectedState: ActivityState.IN_PROGRESS,
            reason: AUTO_DELIVERY_REASON,
            note: t.note,
          },
          user,
          { source: 'AI_REVIEW', precondition },
        );
      });
      return 'delivered';
    } catch (err) {
      const code = errorCodeOf(err);
      const why = err instanceof AutoDeliveryRefused ? err.message : (code ?? describeError(err));
      this.logger.log(`AI review ${job.id}: automatic delivery refused (${why})`);
      return code === 'DELIVERY_NOT_RELEASED' ? 'not_released' : 'manual';
    }
  }

  /**
   * File errors fail at once (the executor uploads another file); so do deterministic AI errors
   * (`isDeterministicAiError`) and `final` failures (a paid result that could not be recorded).
   * Other AI, network and internal errors go back to the queue (attempts² minutes) until the third
   * attempt, then fail for the admin.
   */
  private async fail(
    job: Job,
    err: unknown,
    opts: { final?: boolean } = {},
  ): Promise<ProcessOutcome> {
    const unreadable = err instanceof FileUnreadableError;
    const retryable = !unreadable && !opts.final && !isDeterministicAiError(err);
    const code: FailureCode = unreadable
      ? 'FILE_UNREADABLE'
      : err instanceof AiReviewError || err instanceof Anthropic.APIError
        ? 'AI_ERROR'
        : 'INTERNAL';
    this.logger.warn(`AI review ${job.id}: attempt ${job.attempts} failed (${describeError(err)})`);

    if (retryable && job.attempts < AI_REVIEW_MAX_ATTEMPTS) {
      const waitMinutes = job.attempts * job.attempts;
      const requeued = await withTransaction(this.ds, async (manager) => {
        const ok = await this.updateMine(
          manager,
          job,
          `status = 'QUEUED', next_attempt_at = now() + make_interval(mins => $3::int)`,
          [waitMinutes],
        );
        if (ok)
          await this.audit.record(
            'ai_review.attempt_failed',
            'activity',
            job.activity_id,
            {
              aiReviewId: job.id,
              attempt: job.attempts,
              errorCode: code,
              retryInMinutes: waitMinutes,
            },
            manager,
          );
        return ok;
      });
      return requeued ? 'retry' : this.discarded(job);
    }

    const outbox: Outbox = [];
    const failed = await withTransaction(this.ds, async (manager) => {
      outbox.length = 0;
      const ok = await this.updateMine(
        manager,
        job,
        `status = 'FAILED', error_code = $3, finished_at = now(), next_attempt_at = NULL`,
        [code],
      );
      if (!ok) return false;
      await this.audit.record(
        'ai_review.failed',
        'activity',
        job.activity_id,
        { aiReviewId: job.id, attempts: job.attempts, errorCode: code, retryable },
        manager,
      );
      const task = await this.taskLabel(manager, job.activity_id);
      const tries = job.attempts === 1 ? '1 tentativa' : `${job.attempts} tentativas`;
      const what =
        code === 'AI_ERROR'
          ? retryable
            ? `a IA não respondeu depois de ${tries}`
            : 'a IA recusou ou não concluiu a análise (repetir sozinho não mudaria o resultado)'
          : retryable
            ? `erro no serviço de análise depois de ${tries}`
            : 'o resultado da IA não pôde ser gravado';
      await this.notifications.notifyAdmins(manager, {
        kind: 'AI_REVIEW_FAILED',
        title: 'Pré-revisão da IA falhou',
        body:
          code === 'FILE_UNREADABLE'
            ? `${task.what}: o arquivo enviado não pôde ser lido. O executor foi avisado para enviar outro arquivo e pedir de novo.`
            : `${task.what}: ${what}. Tente de novo ou libere a entrega sem pré-revisão.`,
        link: `/admin/atividades/${job.activity_id}`,
      });
      if (unreadable)
        await this.notifications.notifyPartner(
          manager,
          task.partnerId,
          {
            kind: 'AI_REVIEW_FAILED',
            title: 'Pré-revisão da IA: arquivo não lido',
            body: `${task.what}: não foi possível ler o arquivo enviado. Envie outro arquivo e peça a pré-revisão da IA de novo.`,
            link: `/parceiro/atividades/${job.activity_id}`,
          },
          outbox,
        );
      return true;
    });
    if (!failed) return this.discarded(job);
    await this.notifications.flush(outbox);
    return 'failed';
  }

  /** `site_code · deliverable (REVnn)` as the pipeline notices name a task (never the project). */
  private async taskLabel(manager: EntityManager, activityId: string) {
    const rows: {
      partner_id: string | null;
      site_code: string;
      deliverable_name: string;
      revision: number;
    }[] = await manager.query(
      `SELECT a.partner_id, s.site_code, dt.name AS deliverable_name, a.revision
         FROM activities a
         JOIN sites s ON s.id = a.site_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE a.id = $1`,
      [activityId],
    );
    const r = rows[0];
    return {
      partnerId: r?.partner_id ?? null,
      what: r ? `${r.site_code} · ${r.deliverable_name} (${revisionLabel(r.revision)})` : 'Tarefa',
    };
  }

  /** Bell + immediate e-mail to the task's current executor (e-mails flushed after commit). */
  private async notifyExecutor(
    manager: EntityManager,
    activityId: string,
    body: (what: string) => string,
    outbox: Outbox,
  ) {
    const task = await this.taskLabel(manager, activityId);
    const n: NotificationInput = {
      kind: 'AI_REVIEW_DONE',
      title: 'Pré-revisão da IA concluída',
      body: body(task.what),
      link: `/parceiro/atividades/${activityId}`,
    };
    await this.notifications.notifyPartner(manager, task.partnerId, n, outbox);
  }
}
