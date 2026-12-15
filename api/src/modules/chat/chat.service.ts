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
import { CHAT_CONVERSATIONS_LISTED, CHAT_TIMEOUT_MINUTES, conversationTitle } from './chat.rules';
import {
  assertChatEnabled,
  chatEnabledFor,
  chatProjectAccessible,
  chatProjects,
} from './chat-access';
import {
  ChatAttachmentView,
  ChatConversationSummary,
  ChatConversationsView,
  ChatConversationView,
  ChatMessagesQuery,
  ChatMessageView,
  ChatSentView,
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
 * by its owner (admins included: nobody reads someone else's). A person may keep several per
 * project (sessions): each is answered with its own history only. Sending a question queues it for
 * the analysis service, which writes the answer.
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

  /** The person's conversation about the project with the newest activity (null: none yet). */
  private async latestConversation(manager: EntityManager, user: ClsUser, projectId: string) {
    const rows: { id: string }[] = await manager.query(
      `SELECT c.id FROM chat_conversations c
        WHERE c.user_id = $1 AND c.project_id = $2 AND c.deleted_at IS NULL
        ORDER BY coalesce((SELECT max(m.created_at) FROM chat_messages m
                            WHERE m.conversation_id = c.id AND m.deleted_at IS NULL), c.created_at) DESC,
                 c.created_at DESC, c.id DESC
        LIMIT 1`,
      [user.id, projectId],
    );
    return rows[0]?.id ?? null;
  }

  /** A conversation of the person about the project (anyone else's, or another project's: 404). */
  private async ownConversation(
    manager: EntityManager,
    user: ClsUser,
    projectId: string,
    conversationId: string,
  ) {
    const rows: { id: string }[] = await manager.query(
      `SELECT id FROM chat_conversations
        WHERE id = $1 AND user_id = $2 AND project_id = $3 AND deleted_at IS NULL`,
      [conversationId, user.id, projectId],
    );
    if (!rows[0]) throw new ResourceNotFoundException('Conversa');
    return rows[0].id;
  }

  private async newConversation(manager: EntityManager, user: ClsUser, projectId: string) {
    const rows: { id: string }[] = await manager.query(
      `INSERT INTO chat_conversations (user_id, project_id, created_by, updated_by)
       VALUES ($1, $2, $1, $1) RETURNING id`,
      [user.id, projectId],
    );
    return rows[0].id;
  }

  /**
   * The person's conversations about the project, newest activity first (the session list), with
   * the daily limit: a new conversation has no messages page to carry it.
   */
  async conversations(user: ClsUser, projectId: string): Promise<ChatConversationsView> {
    await this.assertProject(this.ds.manager, user, projectId);
    const settings = await this.catalog.settings();
    const usedToday = await this.usedToday(this.ds.manager, user.id);
    const rows: {
      id: string;
      created_at: Date;
      last_message_at: Date;
      first_text: string | null;
      first_file: string | null;
      pending: boolean;
      unread: boolean;
    }[] = await this.ds.query(
      `SELECT c.id, c.created_at, coalesce(last.at, c.created_at) AS last_message_at,
              first.text AS first_text, first_file.original_name AS first_file,
              EXISTS (SELECT 1 FROM chat_messages p
                       WHERE p.conversation_id = c.id AND p.role = 'USER' AND p.deleted_at IS NULL
                         AND p.status IN ('QUEUED', 'PROCESSING')) AS pending,
              EXISTS (SELECT 1 FROM chat_messages b
                       WHERE b.conversation_id = c.id AND b.role = 'BOT' AND b.deleted_at IS NULL
                         AND b.created_at > coalesce(c.last_read_at, '-infinity'::timestamptz)) AS unread
         FROM chat_conversations c
         LEFT JOIN LATERAL (SELECT max(m.created_at) AS at FROM chat_messages m
                             WHERE m.conversation_id = c.id AND m.deleted_at IS NULL) last ON true
         LEFT JOIN LATERAL (SELECT m.id, m.text FROM chat_messages m
                             WHERE m.conversation_id = c.id AND m.role = 'USER' AND m.deleted_at IS NULL
                             ORDER BY m.created_at, m.id LIMIT 1) first ON true
         LEFT JOIN LATERAL (SELECT f.original_name FROM files f
                             WHERE f.chat_message_id = first.id AND f.kind = 'CHAT_ATTACHMENT'
                               AND f.deleted_at IS NULL
                             ORDER BY f.created_at, f.id LIMIT 1) first_file ON true
        WHERE c.user_id = $1 AND c.project_id = $2 AND c.deleted_at IS NULL
        ORDER BY last_message_at DESC, c.created_at DESC, c.id DESC
        LIMIT ${CHAT_CONVERSATIONS_LISTED}`,
      [user.id, projectId],
    );
    const items: ChatConversationSummary[] = rows.map((r) => ({
      id: r.id,
      title: conversationTitle(r.first_text, r.first_file),
      createdAt: r.created_at,
      lastMessageAt: r.last_message_at,
      pending: r.pending,
      unread: r.unread,
    }));
    return { items, dailyLimit: settings.aiChatDailyLimit, usedToday };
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

  /**
   * One conversation of the person about the project (the chosen one, else the most recent),
   * newest page (oldest first in the page).
   */
  async messages(
    user: ClsUser,
    projectId: string,
    q: ChatMessagesQuery,
  ): Promise<ChatConversationView> {
    await this.assertProject(this.ds.manager, user, projectId);
    const limit = q.limit ?? DEFAULT_PAGE;
    const settings = await this.catalog.settings();
    const usedToday = await this.usedToday(this.ds.manager, user.id);
    const conversation = q.conversationId
      ? await this.ownConversation(this.ds.manager, user, projectId, q.conversationId)
      : await this.latestConversation(this.ds.manager, user, projectId);
    const base = {
      projectId,
      conversationId: conversation,
      dailyLimit: settings.aiChatDailyLimit,
      usedToday,
    };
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

  /**
   * Sends a question (text and/or files) and queues it for the analysis service. It goes into the
   * chosen conversation, a new one (`newConversation`), or else the most recent one.
   */
  async send(user: ClsUser, projectId: string, dto: SendChatMessageDto): Promise<ChatSentView> {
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
      const existing = dto.newConversation
        ? null
        : dto.conversationId
          ? await this.ownConversation(manager, user, projectId, dto.conversationId)
          : await this.latestConversation(manager, user, projectId);
      if (existing) {
        await this.expireStale(manager, existing);
        await this.assertNothingPending(manager, existing);
      }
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
      // Created only now, so a refused question never leaves an empty conversation behind.
      const conversation = existing ?? (await this.newConversation(manager, user, projectId));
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
      return { ...(await this.views(manager, [message]))[0], conversationId: conversation };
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

  /** The owner saw the project's conversations up to now (all of them, or only the one given). */
  async markRead(user: ClsUser, projectId: string, conversationId?: string) {
    await assertChatEnabled(this.ds.manager, user);
    const params: unknown[] = [user.id, projectId];
    const only = conversationId ? `AND id = $${params.push(conversationId)}` : '';
    await this.ds.query(
      `UPDATE chat_conversations SET last_read_at = now()
        WHERE user_id = $1 AND project_id = $2 AND deleted_at IS NULL ${only}`,
      params,
    );
  }

  /**
   * What the menu needs: is the chat on for the person, and how many conversations have an answer
   * they have not seen yet. Never refused, so the menu can follow the chat being turned off and on.
   */
  async unread(user: ClsUser) {
    if (!(await chatEnabledFor(this.ds.manager, user))) return { count: 0, enabled: false };
    const rows: { n: number }[] = await this.ds.query(
      `SELECT count(*)::int AS n FROM chat_conversations c
        WHERE c.user_id = $1 AND c.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM chat_messages m
                       WHERE m.conversation_id = c.id AND m.role = 'BOT' AND m.deleted_at IS NULL
                         AND m.created_at > coalesce(c.last_read_at, '-infinity'::timestamptz))`,
      [user.id],
    );
    return { count: rows[0]?.n ?? 0, enabled: true };
  }
}
