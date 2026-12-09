import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
} from '../../common/exceptions';
import { ClsUser } from '../../common/types/cls-user';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { CatalogService } from '../catalog/catalog.service';
import { CHAT_TIMEOUT_MINUTES } from './chat.rules';
import { chatProjectAccessible, chatProjects } from './chat-access';
import {
  ChatAttachmentView,
  ChatConversationView,
  ChatMessagesQuery,
  ChatMessageView,
  SendChatMessageDto,
} from './dto/chat.dto';

const TZ = 'America/Sao_Paulo';
const DEFAULT_PAGE = 50;

interface MessageRow {
  id: string;
  role: 'USER' | 'BOT';
  text: string;
  status: ChatMessageView['status'];
  error_code: string | null;
  created_at: Date;
  finished_at: Date | null;
}

/**
 * Rollup Bot conversations. A conversation belongs to one person and one project and is read only
 * by its owner (admins included: nobody reads someone else's). Sending a question queues it for the
 * analysis service, which writes the answer.
 */
@Injectable()
export class ChatService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
  ) {}

  private async assertProject(manager: EntityManager, user: ClsUser, projectId: string) {
    if (!(await chatProjectAccessible(manager, user, projectId)))
      throw new ResourceNotFoundException('Projeto');
  }

  /** The projects the person may pick and the one the chat opens on (if still available). */
  async projects(user: ClsUser) {
    const projects = await chatProjects(this.ds.manager, user);
    const rows: { chat_project_id: string | null }[] = await this.ds.query(
      `SELECT chat_project_id FROM users WHERE id = $1`,
      [user.id],
    );
    const saved = rows[0]?.chat_project_id ?? null;
    return {
      projects,
      selectedProjectId: projects.some((p) => p.id === saved) ? saved : null,
    };
  }

  async selectProject(user: ClsUser, projectId: string) {
    await this.assertProject(this.ds.manager, user, projectId);
    await this.ds.query(`UPDATE users SET chat_project_id = $2 WHERE id = $1`, [
      user.id,
      projectId,
    ]);
    return this.projects(user);
  }

  /**
   * Fails (TIMEOUT) the questions waiting for too long, all of them or one conversation's. Applied
   * on read, so a stopped analysis service never leaves "digitando…" forever.
   */
  async expireStale(manager: EntityManager, conversationId?: string): Promise<number> {
    const params: unknown[] = [];
    const only = conversationId ? `AND conversation_id = $${params.push(conversationId)}` : '';
    const rows: { id: string; conversation_id: string }[] = await manager.query(
      `WITH expired AS (
         UPDATE chat_messages
            SET status = 'FAILED', error_code = 'TIMEOUT', finished_at = now(), locked_until = NULL,
                updated_at = now()
          WHERE role = 'USER' AND status IN ('QUEUED', 'PROCESSING') AND deleted_at IS NULL
            AND requested_at < now() - interval '${CHAT_TIMEOUT_MINUTES} minutes' ${only}
         RETURNING id, conversation_id
       )
       SELECT id, conversation_id FROM expired`,
      params,
    );
    for (const r of rows)
      await this.audit.record(
        'chat.timeout',
        'chat_message',
        r.id,
        { conversationId: r.conversation_id },
        manager,
      );
    return rows.length;
  }

  private async conversationId(manager: EntityManager, user: ClsUser, projectId: string) {
    const rows: { id: string }[] = await manager.query(
      `SELECT id FROM chat_conversations WHERE user_id = $1 AND project_id = $2 AND deleted_at IS NULL`,
      [user.id, projectId],
    );
    return rows[0]?.id ?? null;
  }

  /** Questions the person sent today (São Paulo), every project counted. */
  private async usedToday(manager: EntityManager, userId: string): Promise<number> {
    const rows: { n: number }[] = await manager.query(
      `SELECT count(*)::int AS n
         FROM chat_messages m JOIN chat_conversations c ON c.id = m.conversation_id
        WHERE c.user_id = $1 AND m.role = 'USER' AND m.deleted_at IS NULL
          AND m.created_at >= ($2::date::timestamp AT TIME ZONE '${TZ}')`,
      [userId, todaySaoPaulo()],
    );
    return rows[0]?.n ?? 0;
  }

  private async attachmentsOf(manager: EntityManager, messageIds: string[]) {
    const byMessage = new Map<string, ChatAttachmentView[]>();
    if (!messageIds.length) return byMessage;
    const rows: {
      id: string;
      chat_message_id: string;
      original_name: string;
      extension: string;
      size_bytes: string;
    }[] = await manager.query(
      `SELECT id, chat_message_id, original_name, extension, size_bytes FROM files
        WHERE chat_message_id = ANY($1) AND kind = 'CHAT_ATTACHMENT' AND deleted_at IS NULL
        ORDER BY created_at, id`,
      [messageIds],
    );
    for (const r of rows) {
      const list = byMessage.get(r.chat_message_id) ?? [];
      list.push({
        id: r.id,
        name: r.original_name,
        extension: r.extension,
        sizeBytes: Number(r.size_bytes),
      });
      byMessage.set(r.chat_message_id, list);
    }
    return byMessage;
  }

  private async views(manager: EntityManager, rows: MessageRow[]): Promise<ChatMessageView[]> {
    const files = await this.attachmentsOf(
      manager,
      rows.map((r) => r.id),
    );
    return rows.map((r) => ({
      id: r.id,
      role: r.role,
      text: r.text,
      status: r.status,
      errorCode: r.error_code,
      createdAt: r.created_at,
      finishedAt: r.finished_at,
      attachments: files.get(r.id) ?? [],
    }));
  }

  /** The person's conversation about the project, newest page (oldest first in the page). */
  async messages(
    user: ClsUser,
    projectId: string,
    q: ChatMessagesQuery,
  ): Promise<ChatConversationView> {
    await this.assertProject(this.ds.manager, user, projectId);
    const limit = q.limit ?? DEFAULT_PAGE;
    const settings = await this.catalog.settings();
    const usedToday = await this.usedToday(this.ds.manager, user.id);
    const base = { projectId, dailyLimit: settings.aiChatDailyLimit, usedToday };
    const conversation = await this.conversationId(this.ds.manager, user, projectId);
    if (!conversation) return { ...base, messages: [], hasMore: false, pending: false };
    await withTransaction(this.ds, (manager) => this.expireStale(manager, conversation));

    const params: unknown[] = [conversation];
    const before = q.before ? `AND created_at < $${params.push(q.before)}` : '';
    const rows: MessageRow[] = await this.ds.query(
      `SELECT id, role, text, status, error_code, created_at, finished_at FROM chat_messages
        WHERE conversation_id = $1 AND deleted_at IS NULL ${before}
        ORDER BY created_at DESC, id DESC
        LIMIT ${limit + 1}`,
      params,
    );
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    const pendingRows: unknown[] = await this.ds.query(
      `SELECT 1 FROM chat_messages WHERE conversation_id = $1 AND role = 'USER'
          AND status IN ('QUEUED', 'PROCESSING') AND deleted_at IS NULL LIMIT 1`,
      [conversation],
    );
    return {
      ...base,
      messages: await this.views(this.ds.manager, page),
      hasMore,
      pending: pendingRows.length > 0,
    };
  }

  /** Sends a question (text and/or files) and queues it for the analysis service. */
  async send(user: ClsUser, projectId: string, dto: SendChatMessageDto): Promise<ChatMessageView> {
    const text = (dto.text ?? '').trim();
    const fileIds = [...new Set(dto.fileIds ?? [])];
    if (!text && !fileIds.length)
      throw new BusinessException(
        CommonErrorCodes.CHAT_EMPTY_MESSAGE,
        'Escreva sua dúvida ou anexe um arquivo.',
      );
    const settings = await this.catalog.settings();
    return withTransaction(this.ds, async (manager) => {
      await this.assertProject(manager, user, projectId);
      // One send at a time per person: the daily count and the pending check stay exact.
      await manager.query(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, [user.id]);
      await manager.query(
        `INSERT INTO chat_conversations (user_id, project_id, created_by, updated_by)
         VALUES ($1, $2, $1, $1)
         ON CONFLICT (user_id, project_id) WHERE deleted_at IS NULL DO NOTHING`,
        [user.id, projectId],
      );
      const conversation = await this.conversationId(manager, user, projectId);
      await this.expireStale(manager, conversation);
      await this.assertNothingPending(manager, conversation);
      if ((await this.usedToday(manager, user.id)) >= settings.aiChatDailyLimit)
        throw new BusinessException(
          CommonErrorCodes.CHAT_DAILY_LIMIT,
          `Você chegou ao limite de ${settings.aiChatDailyLimit} perguntas de hoje. Volte amanhã.`,
        );
      if (fileIds.length) {
        const ok: { id: string }[] = await manager.query(
          `SELECT id FROM files
            WHERE id = ANY($1) AND kind = 'CHAT_ATTACHMENT' AND created_by = $2 AND project_id = $3
              AND status = 'READY' AND deleted_at IS NULL AND chat_message_id IS NULL
            FOR UPDATE`,
          [fileIds, user.id, projectId],
        );
        if (ok.length !== fileIds.length)
          throw new BusinessException(
            CommonErrorCodes.CHAT_ATTACHMENT_INVALID,
            'Um dos anexos não está disponível. Envie o arquivo de novo.',
          );
      }
      const inserted: MessageRow[] = await manager.query(
        `INSERT INTO chat_messages (conversation_id, role, text, status, requested_at, created_by, updated_by)
         VALUES ($1, 'USER', $2, 'QUEUED', now(), $3, $3)
         RETURNING id, role, text, status, error_code, created_at, finished_at`,
        [conversation, text, user.id],
      );
      const message = inserted[0];
      if (fileIds.length)
        await manager.query(
          `UPDATE files SET chat_message_id = $1, updated_at = now() WHERE id = ANY($2)`,
          [message.id, fileIds],
        );
      // Never the text: the conversation is private.
      await this.audit.record(
        'chat.ask',
        'chat_message',
        message.id,
        { conversationId: conversation, projectId, attachments: fileIds.length },
        manager,
      );
      return (await this.views(manager, [message]))[0];
    });
  }

  private async assertNothingPending(manager: EntityManager, conversationId: string) {
    const pending: unknown[] = await manager.query(
      `SELECT 1 FROM chat_messages WHERE conversation_id = $1 AND role = 'USER'
          AND status IN ('QUEUED', 'PROCESSING') AND deleted_at IS NULL LIMIT 1`,
      [conversationId],
    );
    if (pending.length)
      throw new ConflictException(
        CommonErrorCodes.CHAT_PENDING,
        'Aguarde o Rollup Bot responder a pergunta anterior.',
      );
  }

  /** A failed question goes back to the queue (does not count again for the daily limit). */
  async retry(user: ClsUser, messageId: string): Promise<ChatMessageView> {
    return withTransaction(this.ds, async (manager) => {
      const rows: { conversation_id: string; project_id: string; status: string }[] =
        await manager.query(
          `SELECT m.conversation_id, c.project_id, m.status
             FROM chat_messages m JOIN chat_conversations c ON c.id = m.conversation_id
            WHERE m.id = $1 AND m.role = 'USER' AND m.deleted_at IS NULL
              AND c.user_id = $2 AND c.deleted_at IS NULL
            FOR UPDATE OF m`,
          [messageId, user.id],
        );
      const row = rows[0];
      if (!row) throw new ResourceNotFoundException('Mensagem');
      await this.assertProject(manager, user, row.project_id);
      await manager.query(`SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, [user.id]);
      if (row.status !== 'FAILED')
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          'Só uma pergunta que falhou pode ser enviada de novo.',
        );
      // Only the latest question: the analysis service answers with the conversation up to now,
      // so an older one would be answered out of place.
      const newer: unknown[] = await manager.query(
        `SELECT 1 FROM chat_messages n, chat_messages m
          WHERE m.id = $1 AND n.conversation_id = m.conversation_id AND n.role = 'USER'
            AND n.deleted_at IS NULL AND (n.created_at, n.id) > (m.created_at, m.id)
          LIMIT 1`,
        [messageId],
      );
      if (newer.length)
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          'Só a última pergunta pode ser enviada de novo. Faça a pergunta outra vez.',
        );
      await this.assertNothingPending(manager, row.conversation_id);
      const updated: MessageRow[] = await manager.query(
        `WITH u AS (
           UPDATE chat_messages
              SET status = 'QUEUED', error_code = NULL, requested_at = now(), started_at = NULL,
                  finished_at = NULL, locked_until = NULL, updated_at = now(), updated_by = $2
            WHERE id = $1
           RETURNING id, role, text, status, error_code, created_at, finished_at
         )
         SELECT * FROM u`,
        [messageId, user.id],
      );
      await this.audit.record(
        'chat.retry',
        'chat_message',
        messageId,
        { conversationId: row.conversation_id },
        manager,
      );
      return (await this.views(manager, updated))[0];
    });
  }

  /** The owner saw the conversation up to now. */
  async markRead(user: ClsUser, projectId: string) {
    await this.ds.query(
      `UPDATE chat_conversations SET last_read_at = now()
        WHERE user_id = $1 AND project_id = $2 AND deleted_at IS NULL`,
      [user.id, projectId],
    );
  }

  /** Conversations with an answer the owner has not seen yet (the menu marker). */
  async unread(user: ClsUser) {
    const rows: { n: number }[] = await this.ds.query(
      `SELECT count(*)::int AS n FROM chat_conversations c
        WHERE c.user_id = $1 AND c.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM chat_messages m
                       WHERE m.conversation_id = c.id AND m.role = 'BOT' AND m.deleted_at IS NULL
                         AND m.created_at > coalesce(c.last_read_at, '-infinity'::timestamptz))`,
      [user.id],
    );
    return { count: rows[0]?.n ?? 0 };
  }
}
