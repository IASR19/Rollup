import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { paginate } from '../../common/dto/pagination.dto';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { AiReviewsService } from '../ai-reviews/ai-reviews.service';
import { CatalogService } from '../catalog/catalog.service';
import {
  AI_MODELS,
  monthWindow,
  overBalanceMicroUsd,
  paceProjectionMicroUsd,
  pendingProjectionMicroUsd,
  PersonRow,
  rankPeople,
} from './ai-admin.rules';
import { AiFilterQuery, EffectivenessQuery, RankingsQuery } from './dto/ai-admin.dto';

const TZ = 'America/Sao_Paulo';

/** Start of the São Paulo day `$n` (a date param) as an instant. */
const dayStart = (n: number) => `($${n}::date::timestamp AT TIME ZONE '${TZ}')`;
/** Start of the São Paulo day after `$n`. */
const dayAfter = (n: number) => `(($${n}::date + 1)::timestamp AT TIME ZONE '${TZ}')`;

/** Suggestions per analysis (counts only: the admin never reads their text). */
const FINDING_COUNTS = `LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE f.severity = 'IMPORTANT')::int AS important,
           count(*) FILTER (WHERE f.severity = 'RECOMMENDED')::int AS recommended
      FROM ai_review_findings f
     WHERE f.ai_review_id = ar.id AND f.deleted_at IS NULL) fc ON true`;

/**
 * Tasks still to be analysed: the pre-review is required, the task is alive and in play, and it
 * has no analysis yet, or one in the queue, or one that failed on the file (the executor may ask
 * again). Inactive projects are left out (no work will happen there).
 */
const PENDING_FROM = `
    FROM activities a
    JOIN projects pr ON pr.id = a.project_id AND pr.active = true AND pr.deleted_at IS NULL
    JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
    JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
    LEFT JOIN ai_reviews ar ON ar.activity_id = a.id AND ar.deleted_at IS NULL
   WHERE a.deleted_at IS NULL
     AND a.state NOT IN ('NOT_APPLICABLE', 'PRE_COMPLETED')
     AND ${AiReviewsService.isRequiredSql}
     AND (ar.id IS NULL OR ar.status IN ('QUEUED', 'PROCESSING')
          OR (ar.status = 'FAILED' AND ar.error_code = 'FILE_UNREADABLE'))`;

/** Gestão de IA — numbers: overview (balance, spend, projections), effectiveness and rankings. */
@Injectable()
export class AiAdminStatsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly catalog: CatalogService,
  ) {}

  // --- overview ---

  async overview(month?: string) {
    const today = todaySaoPaulo();
    const current = today.slice(0, 7);
    const m = month ?? current;
    const win = monthWindow(m, today);
    const settings = await this.catalog.settings();
    const range = `e.created_at >= ${dayStart(1)} AND e.created_at < ${dayAfter(2)}`;
    const params = [win.from, win.to];

    const [totals]: { topups: string; spent: string; estimated_models: string[] }[] =
      await this.ds.query(
        `SELECT (SELECT coalesce(sum(amount_micro_usd), 0) FROM ai_credit_topups
                  WHERE deleted_at IS NULL) AS topups,
                (SELECT coalesce(sum(cost_micro_usd), 0) FROM ai_usage_entries) AS spent,
                ARRAY(SELECT DISTINCT model FROM ai_usage_entries
                       WHERE price_estimated ORDER BY model) AS estimated_models`,
      );
    const [monthRow]: {
      spent: string;
      calls: number;
      reviews: number;
      estimated: number;
      chat_spent: string;
      chat_questions: number;
    }[] = await this.ds.query(
      `SELECT coalesce(sum(e.cost_micro_usd), 0) AS spent, count(*)::int AS calls,
              count(DISTINCT e.ai_review_id)::int AS reviews,
              count(*) FILTER (WHERE e.price_estimated)::int AS estimated,
              coalesce(sum(e.cost_micro_usd) FILTER (WHERE e.chat_message_id IS NOT NULL), 0) AS chat_spent,
              count(DISTINCT e.chat_message_id)::int AS chat_questions
         FROM ai_usage_entries e WHERE ${range}`,
      params,
    );
    const daily: { date: string; micro_usd: string; chat_micro_usd: string }[] =
      await this.ds.query(
        `WITH e AS (
         SELECT (e.created_at AT TIME ZONE '${TZ}')::date AS day, e.cost_micro_usd,
                e.chat_message_id IS NOT NULL AS chat
           FROM ai_usage_entries e WHERE ${range})
       SELECT to_char(d, 'YYYY-MM-DD') AS date, coalesce(sum(e.cost_micro_usd), 0) AS micro_usd,
              coalesce(sum(e.cost_micro_usd) FILTER (WHERE e.chat), 0) AS chat_micro_usd
         FROM generate_series($1::date, $2::date, interval '1 day') d
         LEFT JOIN e ON e.day = d::date
        GROUP BY d ORDER BY d`,
        params,
      );
    const byType: { type_id: string; type_name: string; micro_usd: string; reviews: number }[] =
      await this.ds.query(
        `SELECT dt.id AS type_id, dt.name AS type_name, sum(e.cost_micro_usd) AS micro_usd,
                count(DISTINCT e.ai_review_id)::int AS reviews
           FROM ai_usage_entries e
           JOIN ai_reviews ar ON ar.id = e.ai_review_id
           JOIN activities a ON a.id = ar.activity_id
           JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
          WHERE ${range}
          GROUP BY dt.id, dt.name
          ORDER BY sum(e.cost_micro_usd) DESC, dt.name`,
        params,
      );

    const topups = Number(totals.topups);
    const spentTotal = Number(totals.spent);
    const balance = topups - spentTotal;
    const monthSpent = Number(monthRow.spent);
    const monthChat = Number(monthRow.chat_spent);
    // Only the current month has pending work: for another month today's queue means nothing.
    const isCurrent = m === current;
    const pending = isCurrent ? await this.pending(win.to) : null;
    const pendingValue = pending
      ? pendingProjectionMicroUsd(monthSpent, pending.byType, pending.avgByType, pending.overallAvg)
      : null;
    const paceValue = paceProjectionMicroUsd(monthSpent, win.elapsedDays, win.daysInMonth);
    const prices = settings.aiPrices;

    return {
      month: m,
      model: {
        id: settings.aiModel,
        label: AI_MODELS.find((x) => x.id === settings.aiModel)?.label ?? settings.aiModel,
      },
      topupsMicroUsd: topups,
      spentTotalMicroUsd: spentTotal,
      balanceMicroUsd: balance,
      usdBrlRate: settings.usdBrlRate === null ? null : Number(settings.usdBrlRate),
      monthSpentMicroUsd: monthSpent,
      monthCalls: monthRow.calls,
      monthReviews: monthRow.reviews,
      /** Part of the month's spend that went to the Rollup Bot, and the questions it answered. */
      monthChatMicroUsd: monthChat,
      monthChatQuestions: monthRow.chat_questions,
      pendingProjection: {
        valueMicroUsd: pendingValue,
        docs: pending?.docs ?? 0,
        undatedDocs: pending?.undated ?? 0,
      },
      paceProjection: {
        valueMicroUsd: paceValue,
        /** The Rollup Bot's part of the pace projection. */
        chatMicroUsd: paceProjectionMicroUsd(monthChat, win.elapsedDays, win.daysInMonth),
        elapsedDays: win.elapsedDays,
        daysInMonth: win.daysInMonth,
      },
      overBalanceMicroUsd: isCurrent
        ? overBalanceMicroUsd([pendingValue, paceValue], monthSpent, balance)
        : null,
      estimatedEntries: monthRow.estimated,
      unpricedModels: totals.estimated_models.filter((model) => !Object.hasOwn(prices, model)),
      dailySpend: daily.map((d) => ({
        date: d.date,
        microUsd: Number(d.micro_usd),
        chatMicroUsd: Number(d.chat_micro_usd),
      })),
      byType: byType.map((t) => ({
        typeId: t.type_id,
        typeName: t.type_name,
        microUsd: Number(t.micro_usd),
        reviews: t.reviews,
      })),
    };
  }

  /**
   * Rollup Bot in the month: questions asked (by `created_at`), what they cost (ledger entries of
   * the month), per person and per project. Numbers only: the conversations stay private.
   */
  async chat(month?: string) {
    const today = todaySaoPaulo();
    const m = month ?? today.slice(0, 7);
    const win = monthWindow(m, today);
    const params = [win.from, win.to];
    const inMonth = (col: string) => `${col} >= ${dayStart(1)} AND ${col} < ${dayAfter(2)}`;
    const rows: {
      user_id: string;
      user_name: string;
      role: string;
      project_id: string;
      project_name: string;
      questions: number;
      micro_usd: string;
    }[] = await this.ds.query(
      `WITH q AS (
         SELECT c.user_id, c.project_id, count(*)::int AS questions
           FROM chat_messages m JOIN chat_conversations c ON c.id = m.conversation_id
          WHERE m.role = 'USER' AND m.deleted_at IS NULL AND ${inMonth('m.created_at')}
          GROUP BY c.user_id, c.project_id),
       cost AS (
         SELECT c.user_id, c.project_id, sum(e.cost_micro_usd) AS micro_usd
           FROM ai_usage_entries e
           JOIN chat_messages m ON m.id = e.chat_message_id
           JOIN chat_conversations c ON c.id = m.conversation_id
          WHERE ${inMonth('e.created_at')}
          GROUP BY c.user_id, c.project_id)
       SELECT u.id AS user_id, u.name AS user_name, u.role, p.id AS project_id, p.name AS project_name,
              coalesce(q.questions, 0)::int AS questions, coalesce(cost.micro_usd, 0) AS micro_usd
         FROM q FULL JOIN cost USING (user_id, project_id)
         JOIN users u ON u.id = coalesce(q.user_id, cost.user_id)
         JOIN projects p ON p.id = coalesce(q.project_id, cost.project_id)`,
      params,
    );
    const sum = <K extends string>(
      key: (r: (typeof rows)[number]) => K,
      label: (r: (typeof rows)[number]) => Record<string, unknown>,
    ) => {
      const map = new Map<K, Record<string, unknown> & { questions: number; microUsd: number }>();
      for (const r of rows) {
        const k = key(r);
        const cur = map.get(k) ?? { ...label(r), questions: 0, microUsd: 0 };
        cur.questions += r.questions;
        cur.microUsd += Number(r.micro_usd);
        map.set(k, cur);
      }
      return [...map.values()].sort((a, b) => b.microUsd - a.microUsd || b.questions - a.questions);
    };
    const questions = rows.reduce((n, r) => n + r.questions, 0);
    const microUsd = rows.reduce((n, r) => n + Number(r.micro_usd), 0);
    return {
      month: m,
      questions,
      microUsd,
      avgMicroUsd: questions ? Math.round(microUsd / questions) : null,
      byPerson: sum(
        (r) => r.user_id,
        (r) => ({ userId: r.user_id, name: r.user_name, role: r.role }),
      ),
      byProject: sum(
        (r) => r.project_id,
        (r) => ({ projectId: r.project_id, name: r.project_name }),
      ),
    };
  }

  /** Tasks to analyse until `monthEnd` per type, and the average cost of a DONE analysis (90 days). */
  private async pending(monthEnd: string) {
    const due = 'COALESCE(a.replanned_date, a.planned_date, a.sla_due_date)';
    const rows: { type_id: string; docs: number; undated: number }[] = await this.ds.query(
      `SELECT a.deliverable_type_id AS type_id,
              count(*) FILTER (WHERE ${due} <= $1::date)::int AS docs,
              count(*) FILTER (WHERE ${due} IS NULL)::int AS undated
         ${PENDING_FROM}
        GROUP BY a.deliverable_type_id`,
      [monthEnd],
    );
    const avgs: { type_id: string | null; avg: number; overall: number }[] = await this.ds.query(
      `SELECT a.deliverable_type_id AS type_id, avg(c.cost)::float8 AS avg,
              GROUPING(a.deliverable_type_id) AS overall
         FROM (SELECT ar.id, ar.activity_id, sum(e.cost_micro_usd) AS cost
                 FROM ai_reviews ar
                 JOIN ai_usage_entries e ON e.ai_review_id = ar.id
                WHERE ar.status = 'DONE' AND ar.deleted_at IS NULL
                  AND ar.finished_at >= now() - interval '90 days'
                GROUP BY ar.id, ar.activity_id) c
         JOIN activities a ON a.id = c.activity_id
        GROUP BY GROUPING SETS ((a.deliverable_type_id), ())`,
    );
    const avgByType: Record<string, number> = {};
    let overallAvg: number | null = null;
    for (const r of avgs) {
      if (r.avg === null) continue;
      if (r.overall) overallAvg = Math.round(r.avg);
      else avgByType[r.type_id!] = Math.round(r.avg);
    }
    return {
      byType: rows.map((r) => ({ typeId: r.type_id, count: r.docs })),
      docs: rows.reduce((acc, r) => acc + r.docs, 0),
      undated: rows.reduce((acc, r) => acc + r.undated, 0),
      avgByType,
      overallAvg,
    };
  }

  // --- filters ---

  /**
   * WHERE of the analyses in the filter (aliases `ar` ai_reviews, `a` activities). The period reads
   * `finished_at` as São Paulo dates; the default is the current month. The company is the one
   * recorded on the analysis (where the executor was at the time).
   */
  private where(q: AiFilterQuery, params: unknown[], withPartner: boolean): string {
    const today = todaySaoPaulo();
    const win = monthWindow(today.slice(0, 7), today);
    const where = [
      'ar.deleted_at IS NULL',
      `ar.finished_at >= ${dayStart(params.push(q.from ?? win.from))}`,
      `ar.finished_at < ${dayAfter(params.push(q.to ?? win.to))}`,
    ];
    if (q.typeId) where.push(`a.deliverable_type_id = $${params.push(q.typeId)}`);
    if (q.companyId === 'none') where.push('ar.company_id IS NULL');
    else if (q.companyId) where.push(`ar.company_id = $${params.push(q.companyId)}`);
    if (withPartner && q.partnerId) where.push(`ar.partner_id = $${params.push(q.partnerId)}`);
    return where.join(' AND ');
  }

  // --- effectiveness ---

  async effectiveness(q: EffectivenessQuery) {
    const { page, pageSize, skip, take } = paginate(q);
    const params: unknown[] = [];
    const where = this.where(q, params, true);
    const [s]: {
      docs: number;
      findings: number;
      important: number;
      zero_docs: number;
      failed: number;
      waived: number;
    }[] = await this.ds.query(
      `SELECT count(*) FILTER (WHERE ar.status = 'DONE')::int AS docs,
              coalesce(sum(fc.important + fc.recommended) FILTER (WHERE ar.status = 'DONE'), 0)::int AS findings,
              coalesce(sum(fc.important) FILTER (WHERE ar.status = 'DONE'), 0)::int AS important,
              count(*) FILTER (WHERE ar.status = 'DONE'
                                 AND fc.important + fc.recommended = 0)::int AS zero_docs,
              count(*) FILTER (WHERE ar.status = 'FAILED')::int AS failed,
              count(*) FILTER (WHERE ar.status = 'WAIVED')::int AS waived
         FROM ai_reviews ar
         JOIN activities a ON a.id = ar.activity_id
         ${FINDING_COUNTS}
        WHERE ${where}`,
      params,
    );
    const rows: {
      id: string;
      activity_id: string;
      site_code: string;
      type_name: string;
      revision: number;
      partner_name: string | null;
      company_name: string | null;
      finished_at: Date;
      important: number;
      recommended: number;
      auto_delivered: boolean;
      cost: string;
    }[] = await this.ds.query(
      `SELECT ar.id, ar.activity_id, s.site_code, dt.name AS type_name, ar.revision,
              p.name AS partner_name, c.name AS company_name, ar.finished_at,
              fc.important, fc.recommended, ar.auto_delivered,
              (SELECT coalesce(sum(e.cost_micro_usd), 0) FROM ai_usage_entries e
                WHERE e.ai_review_id = ar.id) AS cost
         FROM ai_reviews ar
         JOIN activities a ON a.id = ar.activity_id
         JOIN sites s ON s.id = a.site_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
         LEFT JOIN partners p ON p.id = ar.partner_id
         LEFT JOIN companies c ON c.id = ar.company_id
         ${FINDING_COUNTS}
        WHERE ${where} AND ar.status = 'DONE'
        ORDER BY ar.finished_at DESC, ar.id
        LIMIT ${take} OFFSET ${skip}`,
      params,
    );
    const ratio = (n: number) => (s.docs ? n / s.docs : 0);
    return {
      summary: {
        docs: s.docs,
        avgFindings: ratio(s.findings),
        avgImportant: ratio(s.important),
        zeroPct: ratio(s.zero_docs),
        failed: s.failed,
        waived: s.waived,
      },
      items: rows.map((r) => ({
        aiReviewId: r.id,
        activityId: r.activity_id,
        siteCode: r.site_code,
        typeName: r.type_name,
        revision: r.revision,
        partnerName: r.partner_name,
        companyName: r.company_name,
        finishedAt: r.finished_at,
        important: r.important,
        recommended: r.recommended,
        autoDelivered: r.auto_delivered,
        costMicroUsd: Number(r.cost),
      })),
      total: s.docs,
      page,
      pageSize,
    };
  }

  // --- rankings ---

  async rankings(q: RankingsQuery) {
    return q.kind === 'topics' ? this.topicRanking(q) : this.peopleRanking(q, q.kind);
  }

  /** Most common topics in the filter; findings without a topic are grouped by section. */
  private async topicRanking(q: AiFilterQuery) {
    const params: unknown[] = [];
    const where = this.where(q, params, true);
    const done = `SELECT ar.id FROM ai_reviews ar JOIN activities a ON a.id = ar.activity_id
                   WHERE ${where} AND ar.status = 'DONE'`;
    const [{ total }]: { total: number }[] = await this.ds.query(
      `SELECT count(*)::int AS total FROM (${done}) r`,
      params,
    );
    const rows: {
      topic_id: string | null;
      topic: string | null;
      section: string;
      occurrences: number;
      docs: number;
      important: number;
    }[] = await this.ds.query(
      `WITH r AS (${done})
       SELECT f.topic_id, t.name AS topic, mode() WITHIN GROUP (ORDER BY f.section) AS section,
              count(*)::int AS occurrences, count(DISTINCT f.ai_review_id)::int AS docs,
              count(*) FILTER (WHERE f.severity = 'IMPORTANT')::int AS important
         FROM ai_review_findings f
         JOIN r ON r.id = f.ai_review_id
         LEFT JOIN ai_finding_topics t ON t.id = f.topic_id
        WHERE f.deleted_at IS NULL
        GROUP BY f.topic_id, t.name, (CASE WHEN f.topic_id IS NULL THEN f.section END)
        ORDER BY occurrences DESC, docs DESC, topic ASC NULLS LAST, section ASC
        LIMIT 100`,
      params,
    );
    return {
      items: rows.map((r) => ({
        topicId: r.topic_id,
        topic: r.topic,
        section: r.section,
        occurrences: r.occurrences,
        docs: r.docs,
        docsPct: total ? r.docs / total : 0,
        important: r.important,
      })),
      totalDocs: total,
    };
  }

  /**
   * Executors by suggestions per document (the executor filter does not apply). One row per
   * executor; the company shown is the one of their latest analysis in the filter.
   */
  private async peopleRanking(q: AiFilterQuery, kind: 'worst' | 'best') {
    const params: unknown[] = [];
    const where = this.where(q, params, false);
    const rows: {
      partner_id: string;
      partner_name: string;
      company_name: string | null;
      docs: number;
      important: number;
      recommended: number;
      zero_docs: number;
    }[] = await this.ds.query(
      `SELECT ar.partner_id, p.name AS partner_name,
              (array_agg(c.name ORDER BY ar.finished_at DESC))[1] AS company_name,
              count(*)::int AS docs, sum(fc.important)::int AS important,
              sum(fc.recommended)::int AS recommended,
              count(*) FILTER (WHERE fc.important + fc.recommended = 0)::int AS zero_docs
         FROM ai_reviews ar
         JOIN activities a ON a.id = ar.activity_id
         JOIN partners p ON p.id = ar.partner_id
         LEFT JOIN companies c ON c.id = ar.company_id
         ${FINDING_COUNTS}
        WHERE ${where} AND ar.status = 'DONE'
        GROUP BY ar.partner_id, p.name`,
      params,
    );
    const people: PersonRow[] = rows.map((r) => ({
      partnerId: r.partner_id,
      partnerName: r.partner_name,
      companyName: r.company_name,
      docs: r.docs,
      important: r.important,
      recommended: r.recommended,
      zeroDocs: r.zero_docs,
    }));
    const minDocs = (await this.catalog.settings()).aiRankingMinDocs;
    const { items, excluded } = rankPeople(people, kind, minDocs);
    return { items, excluded, minDocs };
  }
}
