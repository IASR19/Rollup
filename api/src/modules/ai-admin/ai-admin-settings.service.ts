import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
} from '../../common/exceptions';
import { isUniqueViolation, withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { CatalogService } from '../catalog/catalog.service';
import { AppSetting } from '../catalog/entities/catalog.entities';
import type { ChatAudience } from '../chat/chat-access';
import { AI_MODELS, cleanTopic, normalizeTopicName } from './ai-admin.rules';
import { CreateTopupDto, DeleteTopupDto, UpdateAiSettingsDto } from './dto/ai-admin.dto';
import { AiCreditTopup } from './entities/ai-credit-topup.entity';

const TOPIC_TAKEN = 'Já existe um tema com esse nome — use Juntar';

interface TopupRow {
  id: string;
  date: string;
  amount_micro_usd: string;
  note: string | null;
  created_by_name: string | null;
  created_at: Date;
}

const audienceOf = (s: AppSetting): ChatAudience =>
  !s.aiChatEnabled ? 'SUPERADMINS' : s.aiChatPartners ? 'EVERYONE' : 'ADMINS';

/** Gestão de IA — configuration: model, prices, rate, ranking minimum, credit top-ups and topics. */
@Injectable()
export class AiAdminSettingsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
  ) {}

  // --- settings ---

  async view() {
    return this.settingsView(await this.catalog.settings());
  }

  private settingsView(s: AppSetting) {
    return {
      model: s.aiModel,
      models: AI_MODELS,
      prices: s.aiPrices,
      usdBrlRate: s.usdBrlRate === null ? null : Number(s.usdBrlRate),
      rankingMinDocs: s.aiRankingMinDocs,
      chatDailyLimit: s.aiChatDailyLimit,
      chatAudience: audienceOf(s),
    };
  }

  async update(dto: UpdateAiSettingsDto) {
    await this.catalog.settings(); // the row exists from here on
    return withTransaction(this.ds, async (manager) => {
      const repo = manager.getRepository(AppSetting);
      const current = await repo
        .createQueryBuilder('s')
        .setLock('pessimistic_write')
        .where('s.id = 1')
        .getOneOrFail();
      const patch: Partial<AppSetting> = {};
      const fields: string[] = [];
      if (dto.model !== undefined) {
        if (!AI_MODELS.some((m) => m.id === dto.model))
          throw new BusinessException(
            CommonErrorCodes.AI_MODEL_NOT_AVAILABLE,
            'Este modelo não está disponível.',
          );
        patch.aiModel = dto.model;
        fields.push('model');
      }
      if (dto.prices !== undefined) {
        patch.aiPrices = dto.prices;
        fields.push('prices');
      }
      if (dto.usdBrlRate !== undefined) {
        patch.usdBrlRate = dto.usdBrlRate === null ? null : String(dto.usdBrlRate);
        fields.push('usdBrlRate');
      }
      if (dto.rankingMinDocs !== undefined) {
        patch.aiRankingMinDocs = dto.rankingMinDocs;
        fields.push('rankingMinDocs');
      }
      if (dto.chatDailyLimit !== undefined) {
        patch.aiChatDailyLimit = dto.chatDailyLimit;
        fields.push('chatDailyLimit');
      }
      if (dto.chatAudience !== undefined) {
        patch.aiChatEnabled = dto.chatAudience !== 'SUPERADMINS';
        patch.aiChatPartners = dto.chatAudience === 'EVERYONE';
        fields.push('chatAudience');
      }
      const next = { ...current, ...patch };
      if (!Object.hasOwn(next.aiPrices, next.aiModel))
        throw new BusinessException(
          CommonErrorCodes.AI_MODEL_PRICE_MISSING,
          'Cadastre o preço do modelo escolhido.',
        );
      if (fields.length) {
        await repo.update(1, { ...patch, updatedAt: new Date() });
        await this.audit.record(
          'ai_settings.update',
          'settings',
          '1',
          {
            fields,
            ...(patch.aiModel && { model: patch.aiModel }),
            ...(dto.chatAudience && { chatAudience: dto.chatAudience }),
          },
          manager,
        );
      }
      return this.settingsView(next);
    });
  }

  // --- credit top-ups ---

  async topups() {
    const items = (await this.topupRows()).map((r) => this.topupView(r));
    return { items, totalMicroUsd: items.reduce((acc, t) => acc + t.amountMicroUsd, 0) };
  }

  private async topupRows(id?: string): Promise<TopupRow[]> {
    return this.ds.query(
      `SELECT t.id, to_char(t.topup_date, 'YYYY-MM-DD') AS date, t.amount_micro_usd, t.note,
              u.name AS created_by_name, t.created_at
         FROM ai_credit_topups t
         LEFT JOIN users u ON u.id = t.created_by
        WHERE t.deleted_at IS NULL ${id ? 'AND t.id = $1' : ''}
        ORDER BY t.topup_date DESC, t.created_at DESC`,
      id ? [id] : [],
    );
  }

  private topupView(r: TopupRow) {
    return {
      id: r.id,
      date: r.date,
      amountMicroUsd: Number(r.amount_micro_usd),
      note: r.note,
      createdByName: r.created_by_name,
      createdAt: r.created_at,
    };
  }

  async createTopup(dto: CreateTopupDto) {
    const id = await withTransaction(this.ds, async (manager) => {
      const repo = manager.getRepository(AiCreditTopup);
      const saved = await repo.save(
        repo.create({
          topupDate: dto.date,
          amountMicroUsd: String(dto.amountMicroUsd),
          note: dto.note ?? null,
        }),
      );
      await this.audit.record(
        'ai_topup.create',
        'ai_topup',
        saved.id,
        { date: dto.date, amountMicroUsd: dto.amountMicroUsd },
        manager,
      );
      return saved.id;
    });
    const [row] = await this.topupRows(id);
    return this.topupView(row);
  }

  async deleteTopup(id: string, dto: DeleteTopupDto, userId: string) {
    await withTransaction(this.ds, async (manager) => {
      const rows: { date: string; amount_micro_usd: string }[] = await manager.query(
        `WITH d AS (
           UPDATE ai_credit_topups
              SET deleted_at = now(), updated_at = now(), updated_by = $3, deleted_reason = $2
            WHERE id = $1 AND deleted_at IS NULL
           RETURNING topup_date, amount_micro_usd)
         SELECT to_char(topup_date, 'YYYY-MM-DD') AS date, amount_micro_usd FROM d`,
        [id, dto.reason, userId],
      );
      if (!rows[0]) throw new ResourceNotFoundException('Recarga');
      await this.audit.record(
        'ai_topup.delete',
        'ai_topup',
        id,
        {
          reason: dto.reason,
          date: rows[0].date,
          amountMicroUsd: Number(rows[0].amount_micro_usd),
        },
        manager,
      );
    });
  }

  // --- topics ---

  async topics() {
    const rows: { id: string; name: string; uses: number; last_used_at: Date | null }[] =
      await this.ds.query(
        `SELECT t.id, t.name, count(f.id)::int AS uses, max(f.created_at) AS last_used_at
           FROM ai_finding_topics t
           LEFT JOIN ai_review_findings f ON f.topic_id = t.id AND f.deleted_at IS NULL
          GROUP BY t.id, t.name
          ORDER BY uses DESC, t.name ASC`,
      );
    return {
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        uses: r.uses,
        lastUsedAt: r.last_used_at,
      })),
    };
  }

  async renameTopic(id: string, typed: string) {
    const name = cleanTopic(typed, '');
    const normalized = normalizeTopicName(name);
    if (!normalized)
      throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Informe o nome do tema.');
    try {
      return await withTransaction(this.ds, async (manager) => {
        const [current]: { name: string }[] = await manager.query(
          `SELECT name FROM ai_finding_topics WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!current) throw new ResourceNotFoundException('Tema');
        const taken: unknown[] = await manager.query(
          `SELECT 1 FROM ai_finding_topics WHERE normalized_name = $1 AND id <> $2`,
          [normalized, id],
        );
        if (taken.length)
          throw new ConflictException(CommonErrorCodes.AI_TOPIC_NAME_TAKEN, TOPIC_TAKEN);
        await manager.query(
          `UPDATE ai_finding_topics SET name = $2, normalized_name = $3 WHERE id = $1`,
          [id, name, normalized],
        );
        await this.audit.record(
          'ai_topic.rename',
          'ai_topic',
          id,
          { from: current.name, to: name },
          manager,
        );
        return { id, name };
      });
    } catch (error) {
      // A topic created at the same time with the same name (the worker creates topics).
      if (isUniqueViolation(error))
        throw new ConflictException(CommonErrorCodes.AI_TOPIC_NAME_TAKEN, TOPIC_TAKEN);
      throw error;
    }
  }

  /** Moves the findings of `id` to `intoId` and deletes `id`, in one transaction. */
  async mergeTopic(id: string, intoId: string) {
    if (id === intoId)
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'Escolha outro tema para juntar.',
      );
    return withTransaction(this.ds, async (manager) => {
      // Locks both rows (in id order); the worker's finding inserts wait on them.
      const found: { id: string }[] = await manager.query(
        `SELECT id FROM ai_finding_topics WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
        [[id, intoId]],
      );
      if (found.length !== 2) throw new ResourceNotFoundException('Tema');
      // Soft-deleted findings move too: the topic row is deleted and the FK restricts.
      const [{ moved }]: { moved: number }[] = await manager.query(
        `WITH m AS (
           UPDATE ai_review_findings SET topic_id = $2, updated_at = now()
            WHERE topic_id = $1
           RETURNING 1)
         SELECT count(*)::int AS moved FROM m`,
        [id, intoId],
      );
      await manager.query(`DELETE FROM ai_finding_topics WHERE id = $1`, [id]);
      await this.audit.record('ai_topic.merge', 'ai_topic', id, { intoId, moved }, manager);
      return { intoId, moved };
    });
  }
}
