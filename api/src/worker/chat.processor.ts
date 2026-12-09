import Anthropic from '@anthropic-ai/sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import {
  callCostMicroUsd,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_PRICES,
  SPREADSHEET_EXTENSIONS,
  TokenUsage,
  UsagePart,
} from '../modules/ai-admin/ai-admin.rules';
import { AuditService } from '../modules/audit/audit.service';
import {
  CHAT_HISTORY_MESSAGES,
  CHAT_IMAGE_EXTENSIONS,
  CHAT_TIMEOUT_MINUTES,
  filesToResend,
  HistoryMessage,
  historyTurns,
} from '../modules/chat/chat.rules';
import { ChatService } from '../modules/chat/chat.service';
import { FilesService } from '../modules/files/files.service';
import { STORAGE_DRIVER, StorageDriver } from '../modules/files/storage/storage.driver';
import { withTransaction } from '../shared/helpers/transaction';
import { AiClient, AiReviewError, ChatResult } from './ai-client';
import {
  AI_CLIENT,
  AiSettings,
  describeError,
  isDeterministicAiError,
  readAiSettings,
} from './ai-review.processor';
import { ATTACHMENT_LIMITS, imageSize, imageType, isPdf } from './attachments';
import type { RemoteFile } from './chat-prompt';
import { FileUnreadableError, ReportConverter } from './report-converter';

/** Converter for the chat's spreadsheets: a shorter timeout (the question waits at most 3 min). */
export const CHAT_CONVERTER = Symbol('CHAT_CONVERTER');
export const CHAT_CONVERSION_TIMEOUT_MS = 60 * 1000;

/** Premises stay at the provider this long, reused by every question meanwhile. */
export const PREMISES_REMOTE_TTL_SECONDS = 6 * 60 * 60;
/** A cached premise is uploaded again when it expires within this (a question never meets it gone). */
const REMOTE_RENEW_MARGIN_MINUTES = 30;
/** The question's files at the provider: deleted after the answer; this only covers a crash. */
const ATTACHMENT_REMOTE_TTL_SECONDS = 60 * 60;

export type ChatFailureCode =
  'AI_ERROR' | 'FILE_UNREADABLE' | 'NO_PREMISES' | 'PREMISES_TOO_LARGE' | 'TOO_LARGE' | 'INTERNAL';

export type ChatOutcome = 'idle' | 'done' | 'failed';

/** A question claimed by this service. `lease` (started_at as text) tells this claim from a later one. */
interface ChatJob {
  id: string;
  conversation_id: string;
  project_id: string;
  text: string;
  attempts: number;
  lease: string;
}

/** A file of ours read and ready to send. */
interface LocalFile {
  name: string;
  kind: 'pdf' | 'image';
  mediaType: string;
  data: Buffer;
}

interface PremiseRow {
  id: string;
  name: string;
  storageKey: string;
}

class ChatFailure extends Error {
  constructor(readonly code: ChatFailureCode) {
    super(code);
    this.name = 'ChatFailure';
  }
}

/** The request (premises, attachments and history together) is larger than the model accepts. */
function isTooLarge(err: unknown): boolean {
  if (!(err instanceof Anthropic.APIError)) return false;
  if (err.status === 413) return true;
  return (
    err.status === 400 && /prompt is too long|too many pages|maximum.*pages/i.test(err.message)
  );
}

/** Which failure a question gets; `hadFiles` tells the premises apart from the attachments. */
export function chatFailureCode(err: unknown, hadFiles: boolean): ChatFailureCode {
  if (err instanceof ChatFailure) return err.code;
  if (err instanceof FileUnreadableError) return 'FILE_UNREADABLE';
  if (isTooLarge(err)) return hadFiles ? 'TOO_LARGE' : 'PREMISES_TOO_LARGE';
  if (err instanceof AiReviewError || err instanceof Anthropic.APIError) return 'AI_ERROR';
  return 'INTERNAL';
}

/**
 * Rollup Bot's queue: takes the oldest QUEUED question (`FOR UPDATE SKIP LOCKED`), sends the
 * project's premises (uploaded once and reused through `ai_remote_files`, so the cache hits), the
 * recent conversation and the question's files, and records the answer as a BOT message. No
 * automatic retry: the person sees the failure at once and can ask again ("Tentar de novo").
 *
 * Every write is guarded by `status = 'PROCESSING'` and this claim's lease: a question that timed
 * out meanwhile gets no answer (the usage is still recorded: the call was paid for).
 */
@Injectable()
export class ChatProcessor {
  private readonly logger = new Logger(ChatProcessor.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly chat: ChatService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
    @Inject(AI_CLIENT) private readonly ai: AiClient,
    @Inject(CHAT_CONVERTER) private readonly converter: ReportConverter,
  ) {}

  /** Answers at most one question. `idle` = nothing in the queue. */
  async processNext(): Promise<ChatOutcome> {
    const job = await this.claim();
    if (!job) return 'idle';

    let settings: AiSettings = { aiModel: DEFAULT_AI_MODEL, prices: DEFAULT_AI_PRICES };
    const uploaded: string[] = [];
    let premises: PremiseRow[] = [];
    let hadFiles = false;
    let result: ChatResult;
    try {
      settings = await readAiSettings(this.ds);
      premises = await this.premisesOf(job.project_id);
      const { turns, current, previous } = await this.conversation(job);
      hadFiles = current.length + previous.length > 0;
      if (!(await this.stillMine(job))) return this.discarded(job);

      const remotePremises = await this.remotePremises(premises);
      const send = async (files: LocalFile[]): Promise<RemoteFile[]> => {
        const out: RemoteFile[] = [];
        for (const f of files) {
          const r = await this.ai.uploadFile(
            f.name,
            f.data,
            f.mediaType,
            ATTACHMENT_REMOTE_TTL_SECONDS,
          );
          uploaded.push(r.id);
          out.push({ name: f.name, fileId: r.id, kind: f.kind });
        }
        return out;
      };
      result = await this.ai.chat({
        model: settings.aiModel,
        premises: remotePremises,
        turns,
        attachments: await send(current),
        previousAttachments: await send(previous),
      });
    } catch (err) {
      // A response that arrived but could not be used (refusal, cut output) was still paid for.
      if (err instanceof AiReviewError && err.usage)
        await this.recordUsage(job, err.model ?? settings.aiModel, err.usage, settings, err.parts);
      // A premise id the provider no longer knows would fail every question: upload them again
      // (not on a rate limit or a timeout, which say nothing about the files).
      if (err instanceof Anthropic.APIError && isDeterministicAiError(err))
        await this.forgetRemote(premises.map((p) => p.id));
      return this.fail(job, chatFailureCode(err, hadFiles), err);
    } finally {
      await Promise.all(uploaded.map((id) => this.ai.deleteFile(id)));
    }
    await this.recordUsage(job, result.model, result.usage, settings, result.parts);
    return this.complete(
      job,
      premises.map((p) => p.id),
      result,
    );
  }

  /** Fails questions waiting too long (TIMEOUT), then claims the oldest one. */
  private async claim(): Promise<ChatJob | null> {
    return withTransaction(this.ds, async (manager) => {
      await this.chat.expireStale(manager);
      const due: { id: string }[] = await manager.query(
        `SELECT id FROM chat_messages
          WHERE role = 'USER' AND status = 'QUEUED' AND deleted_at IS NULL
          ORDER BY requested_at, id
          LIMIT 1
          FOR UPDATE SKIP LOCKED`,
      );
      if (!due[0]) return null;
      const claimed: ChatJob[] = await manager.query(
        `WITH claimed AS (
           UPDATE chat_messages
              SET status = 'PROCESSING', attempts = attempts + 1, started_at = now(),
                  locked_until = now() + interval '${CHAT_TIMEOUT_MINUTES} minutes',
                  updated_at = now()
            WHERE id = $1
           RETURNING id, conversation_id, text, attempts, started_at::text AS lease
         )
         SELECT claimed.*, c.project_id
           FROM claimed JOIN chat_conversations c ON c.id = claimed.conversation_id`,
        [due[0].id],
      );
      return claimed[0] ?? null;
    });
  }

  /** The project's ready premises, always in the same order (by id): the cached prefix repeats. */
  private async premisesOf(projectId: string): Promise<PremiseRow[]> {
    const files = await this.files.premisesOf(this.ds.manager, projectId);
    if (!files.length) throw new ChatFailure('NO_PREMISES');
    return files
      .map((f) => ({ id: f.id, name: f.originalName, storageKey: f.storageKey }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /**
   * The premises' ids at the provider: reused while they stay valid for a while yet, else uploaded
   * again (and the new id kept).
   */
  private async remotePremises(premises: PremiseRow[]): Promise<RemoteFile[]> {
    const ids = premises.map((p) => p.id);
    const rows: { file_id: string; remote_id: string }[] = await this.ds.query(
      `SELECT file_id, remote_id FROM ai_remote_files
        WHERE file_id = ANY($1::uuid[])
          AND expires_at > now() + interval '${REMOTE_RENEW_MARGIN_MINUTES} minutes'`,
      [ids],
    );
    const known = new Map(rows.map((r) => [r.file_id, r.remote_id]));
    const out: RemoteFile[] = [];
    for (const p of premises) {
      let remoteId = known.get(p.id);
      if (!remoteId) {
        const data = await this.storage.getObject(p.storageKey);
        if (!isPdf(data)) throw new ChatFailure('INTERNAL');
        const r = await this.ai.uploadFile(
          p.name,
          data,
          'application/pdf',
          PREMISES_REMOTE_TTL_SECONDS,
        );
        remoteId = r.id;
        await this.ds.query(
          `INSERT INTO ai_remote_files (file_id, remote_id, expires_at) VALUES ($1, $2, $3)
           ON CONFLICT (file_id) DO UPDATE
             SET remote_id = EXCLUDED.remote_id, expires_at = EXCLUDED.expires_at,
                 created_at = now()`,
          [p.id, r.id, r.expiresAt],
        );
      }
      out.push({ name: p.name, fileId: remoteId, kind: 'pdf' });
    }
    return out;
  }

  private async forgetRemote(fileIds: string[]): Promise<void> {
    if (!fileIds.length) return;
    await this.ds
      .query(`DELETE FROM ai_remote_files WHERE file_id = ANY($1::uuid[])`, [fileIds])
      .catch((e: unknown) => this.logger.warn(`chat: remote premises kept (${describeError(e)})`));
  }

  /**
   * The conversation as turns (the last `CHAT_HISTORY_MESSAGES` messages + the question) and the
   * files sent again: the question's own (unreadable → the question fails) and the previous
   * question's (unreadable ones are left out: they were only context).
   */
  private async conversation(job: ChatJob) {
    const rows: { id: string; role: 'USER' | 'BOT'; text: string }[] = await this.ds.query(
      `SELECT id, role, text FROM chat_messages
        WHERE conversation_id = $1 AND id <> $2 AND deleted_at IS NULL
          AND NOT (role = 'USER' AND status IN ('QUEUED', 'PROCESSING'))
        ORDER BY created_at DESC, id DESC
        LIMIT ${CHAT_HISTORY_MESSAGES}`,
      [job.conversation_id, job.id],
    );
    const ids = [...rows.map((r) => r.id), job.id];
    const fileRows: { id: string; original_name: string; chat_message_id: string }[] =
      await this.ds.query(
        `SELECT id, original_name, chat_message_id FROM files
          WHERE chat_message_id = ANY($1::uuid[]) AND kind = 'CHAT_ATTACHMENT'
            AND status = 'READY' AND deleted_at IS NULL
          ORDER BY created_at, id`,
        [ids],
      );
    const attachmentsOf = (messageId: string) =>
      fileRows
        .filter((f) => f.chat_message_id === messageId)
        .map((f) => ({ id: f.id, name: f.original_name }));
    const history: HistoryMessage[] = rows
      .reverse()
      .map((r) => ({ id: r.id, role: r.role, text: r.text, attachments: attachmentsOf(r.id) }));
    const question: HistoryMessage = {
      id: job.id,
      role: 'USER',
      text: job.text,
      attachments: attachmentsOf(job.id),
    };

    const resend = filesToResend(history, question);
    const own = new Set(question.attachments.map((a) => a.id));
    const current: LocalFile[] = [];
    const previous: LocalFile[] = [];
    for (const id of resend) {
      if (own.has(id)) {
        current.push(await this.readFile(id));
        continue;
      }
      try {
        previous.push(await this.readFile(id));
      } catch (err) {
        if (!(err instanceof FileUnreadableError)) throw err;
      }
    }
    return { turns: historyTurns([...history, question]), current, previous };
  }

  /** A question's file as the model reads it: PDF as is, spreadsheet → PDF, PNG/JPEG checked. */
  private async readFile(fileId: string): Promise<LocalFile> {
    const rows: { original_name: string; extension: string | null; storage_key: string }[] =
      await this.ds.query(`SELECT original_name, extension, storage_key FROM files WHERE id = $1`, [
        fileId,
      ]);
    const row = rows[0];
    if (!row) throw new FileUnreadableError('Attachment not found');
    const ext = (row.extension ?? '').toLowerCase();
    const data = await this.storage.getObject(row.storage_key);
    const name = row.original_name;
    if ((SPREADSHEET_EXTENSIONS as readonly string[]).includes(ext))
      return {
        name,
        kind: 'pdf',
        mediaType: 'application/pdf',
        data: await this.converter.toPdf(data, []),
      };
    if (ext === 'pdf') {
      if (!isPdf(data)) throw new FileUnreadableError('Attachment is not a PDF');
      return { name, kind: 'pdf', mediaType: 'application/pdf', data };
    }
    if ((CHAT_IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
      const mediaType = imageType(data);
      const size = imageSize(data);
      if (
        !mediaType ||
        !size ||
        data.length > ATTACHMENT_LIMITS.maxImageBytes ||
        Math.max(size.width, size.height) > ATTACHMENT_LIMITS.maxEdge
      )
        throw new FileUnreadableError('Image not accepted by the model');
      return { name, kind: 'image', mediaType, data };
    }
    throw new FileUnreadableError('Attachment type not supported');
  }

  private async stillMine(job: ChatJob): Promise<boolean> {
    const rows: unknown[] = await this.ds.query(
      `SELECT 1 FROM chat_messages WHERE id = $1 AND status = 'PROCESSING' AND started_at = $2::timestamptz`,
      [job.id, job.lease],
    );
    return rows.length > 0;
  }

  /** Guarded update of this claim's row; false when the question is no longer ours. */
  private async updateMine(
    manager: EntityManager,
    job: ChatJob,
    set: string,
    params: unknown[] = [],
  ): Promise<boolean> {
    const rows: unknown[] = await manager.query(
      `WITH u AS (
         UPDATE chat_messages SET ${set}, locked_until = NULL, updated_at = now()
          WHERE id = $1 AND status = 'PROCESSING' AND started_at = $2::timestamptz
         RETURNING id
       )
       SELECT id FROM u`,
      [job.id, job.lease, ...params],
    );
    return rows.length > 0;
  }

  private discarded(job: ChatJob): ChatOutcome {
    this.logger.log(`chat ${job.id}: no longer processing, answer discarded`);
    return 'done';
  }

  /** One ledger entry per paid call; a failed insert is logged and the answer goes on. */
  private async recordUsage(
    job: ChatJob,
    model: string,
    usage: TokenUsage,
    settings: AiSettings,
    parts: UsagePart[] = [],
  ): Promise<void> {
    try {
      const { cost, estimated } = callCostMicroUsd(
        parts.length ? parts : [{ model, usage }],
        settings.aiModel,
        settings.prices,
      );
      await this.ds.query(
        `INSERT INTO ai_usage_entries
           (chat_message_id, model, input_tokens, cache_write_tokens, cache_read_tokens,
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
      this.logger.warn(`chat ${job.id}: usage entry not recorded (${describeError(err)})`);
    }
  }

  /** DONE + the BOT message + audit (no text), in one transaction. */
  private async complete(
    job: ChatJob,
    premisesFileIds: string[],
    result: ChatResult,
  ): Promise<ChatOutcome> {
    const u = result.usage;
    const input = u.inputTokens + u.cacheWriteTokens + u.cacheReadTokens;
    let written: boolean;
    try {
      written = await withTransaction(this.ds, async (manager) => {
        const ok = await this.updateMine(
          manager,
          job,
          `status = 'DONE', error_code = NULL, finished_at = now(), model = $3,
           input_tokens = $4, output_tokens = $5, premises_file_ids = $6::uuid[]`,
          [result.model, input, u.outputTokens, premisesFileIds],
        );
        if (!ok) return false;
        await manager.query(
          `INSERT INTO chat_messages (conversation_id, role, text, reply_to_id)
           VALUES ($1, 'BOT', $2, $3)`,
          [job.conversation_id, result.text, job.id],
        );
        await this.audit.record(
          'chat.answer',
          'chat_message',
          job.id,
          {
            conversationId: job.conversation_id,
            model: result.model,
            inputTokens: input,
            outputTokens: u.outputTokens,
          },
          manager,
        );
        return true;
      });
    } catch (err) {
      return this.fail(job, 'INTERNAL', err);
    }
    if (!written) return this.discarded(job);
    this.logger.log(`chat ${job.id}: answered, in=${input} out=${u.outputTokens}`);
    return 'done';
  }

  private async fail(job: ChatJob, code: ChatFailureCode, err: unknown): Promise<ChatOutcome> {
    this.logger.warn(`chat ${job.id}: failed ${code} (${describeError(err)})`);
    const failed = await withTransaction(this.ds, async (manager) => {
      const ok = await this.updateMine(
        manager,
        job,
        `status = 'FAILED', error_code = $3, finished_at = now()`,
        [code],
      );
      if (ok)
        await this.audit.record(
          'chat.failed',
          'chat_message',
          job.id,
          { conversationId: job.conversation_id, errorCode: code },
          manager,
        );
      return ok;
    });
    return failed ? 'failed' : this.discarded(job);
  }
}
