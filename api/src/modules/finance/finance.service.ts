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
import { centsToDecimal, toCsv } from '../../shared/csv/csv';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { withTransaction } from '../../shared/helpers/transaction';
import { overdueSql } from '../activities/activity.sql';
import { AuditService } from '../audit/audit.service';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import { CancelPayoutDto, CloseMonthDto, PayoutListQuery } from './dto/finance.dto';
import { Payout, PayoutItem } from './entities/payout.entities';

const INT_MAX = 2_147_483_647;
const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** "2026-12" → "dezembro/2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-');
  return `${MONTHS[Number(m) - 1]}/${y}`;
}

export function formatBrl(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(cents / 100)
    .replace(/\s/g, ' ');
}

function formatDateBr(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

/** Documents approved by the client and not in any closing yet (what the executor has to receive). */
const RECEIVABLE_FROM = `
   FROM activities a
   JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
  WHERE a.deleted_at IS NULL AND a.partner_id IS NOT NULL AND a.state = 'CLIENT_APPROVED'
    AND NOT EXISTS (SELECT 1 FROM payout_items pi WHERE pi.activity_id = a.id AND pi.deleted_at IS NULL)`;

/** Work assigned and not approved by the client yet (what the executor is expected to earn). */
const FORECAST_FROM = `
   FROM activities a
   JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
   JOIN projects pr ON pr.id = a.project_id AND pr.active = true AND pr.deleted_at IS NULL
   JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
  WHERE a.deleted_at IS NULL AND a.partner_id IS NOT NULL
    AND a.state NOT IN ('CLIENT_APPROVED','PRE_COMPLETED','NOT_APPLICABLE')`;

/** Client approval on or before the last day of the month in $1 (YYYY-MM, São Paulo dates). */
const APPROVED_UNTIL_MONTH = `(a.client_approved_at AT TIME ZONE 'America/Sao_Paulo')::date < (($1 || '-01')::date + interval '1 month')::date`;

interface ItemRow {
  activity_id: string;
  partner_id: string;
  site_code: string;
  deliverable: string;
  project_name: string;
  nickname: string;
  confidential: boolean;
  client_approved_at: Date | null;
  amount_cents: number;
}

/**
 * Executor payments. Each document of a project's pipeline has a price; a document counts as
 * "a receber" once the client approves it, and the monthly closing freezes those documents and
 * their prices into one paid batch per executor.
 */
@Injectable()
export class FinanceService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private currentMonth() {
    return todaySaoPaulo().slice(0, 7);
  }

  // --- admin ---

  async summary() {
    const rows: {
      id: string;
      name: string;
      active: boolean;
      forecast_cents: string;
      forecast_count: number;
      receivable_cents: string;
      receivable_count: number;
      missing_price: number;
      paid_cents: string;
    }[] = await this.ds.query(
      `WITH f AS (SELECT a.partner_id, SUM(pd.price_cents) AS cents, COUNT(*)::int AS n ${FORECAST_FROM} GROUP BY a.partner_id),
            r AS (SELECT a.partner_id, SUM(pd.price_cents) AS cents, COUNT(*)::int AS n,
                         COUNT(*) FILTER (WHERE pd.price_cents = 0)::int AS missing ${RECEIVABLE_FROM} GROUP BY a.partner_id),
            p AS (SELECT partner_id, SUM(total_cents) AS cents FROM payouts WHERE deleted_at IS NULL GROUP BY partner_id)
       SELECT pa.id, pa.name, pa.active,
              COALESCE(f.cents, 0)::text AS forecast_cents, COALESCE(f.n, 0) AS forecast_count,
              COALESCE(r.cents, 0)::text AS receivable_cents, COALESCE(r.n, 0) AS receivable_count,
              COALESCE(r.missing, 0) AS missing_price, COALESCE(p.cents, 0)::text AS paid_cents
         FROM partners pa
         LEFT JOIN f ON f.partner_id = pa.id
         LEFT JOIN r ON r.partner_id = pa.id
         LEFT JOIN p ON p.partner_id = pa.id
        WHERE (pa.deleted_at IS NULL AND pa.active = true) OR f.n > 0 OR r.n > 0 OR p.cents > 0
        ORDER BY pa.name`,
    );
    const partners = rows.map((r) => ({
      id: r.id,
      name: r.name,
      active: r.active,
      forecastCents: Number(r.forecast_cents),
      forecastCount: r.forecast_count,
      receivableCents: Number(r.receivable_cents),
      receivableCount: r.receivable_count,
      missingPrice: r.missing_price,
      paidCents: Number(r.paid_cents),
    }));
    const sum = (k: 'forecastCents' | 'receivableCents' | 'paidCents' | 'missingPrice') =>
      partners.reduce((acc, p) => acc + p[k], 0);
    const [{ missing_pipeline }]: { missing_pipeline: number }[] = await this.ds.query(
      `SELECT COUNT(*)::int AS missing_pipeline FROM project_deliverables pd
         JOIN projects pr ON pr.id = pd.project_id AND pr.active = true AND pr.deleted_at IS NULL
        WHERE pd.price_cents = 0 AND pd.deleted_at IS NULL`,
    );
    return {
      currentMonth: this.currentMonth(),
      totals: {
        forecastCents: sum('forecastCents'),
        receivableCents: sum('receivableCents'),
        paidCents: sum('paidCents'),
        missingPrice: sum('missingPrice'),
      },
      /** Pipeline steps of active projects still without a price. */
      unpricedSteps: missing_pipeline,
      partners,
    };
  }

  /** What closing `month` would pay, per executor. */
  async preview(month: string) {
    this.ensureClosable(month);
    const groups = await this.closingGroups(this.ds.manager, month);
    const [{ missing }]: { missing: number }[] = await this.ds.query(
      `SELECT COUNT(*)::int AS missing ${RECEIVABLE_FROM} AND pd.price_cents = 0 AND ${APPROVED_UNTIL_MONTH}`,
      [month],
    );
    const [{ closed }]: { closed: number }[] = await this.ds.query(
      `SELECT COUNT(*)::int AS closed FROM payouts WHERE month = $1 AND deleted_at IS NULL`,
      [month],
    );
    return {
      month,
      /** Executors already closed in this month (left out of this closing). */
      alreadyClosed: closed,
      missingPrice: missing,
      totalCents: groups.reduce((acc, g) => acc + g.totalCents, 0),
      partners: groups.map((g) => ({
        id: g.partnerId,
        name: g.name,
        count: g.items.length,
        totalCents: g.totalCents,
      })),
    };
  }

  async close(dto: CloseMonthDto) {
    this.ensureClosable(dto.month);
    const outbox: Outbox = [];
    const created = await withTransaction(this.ds, async (manager) => {
      await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended('finance:closing', 0))`);
      const groups = await this.closingGroups(manager, dto.month);
      if (!groups.length && (await manager.getRepository(Payout).existsBy({ month: dto.month })))
        throw new ConflictException(
          CommonErrorCodes.FINANCE_MONTH_CLOSED,
          `O mês de ${monthLabel(dto.month)} já foi fechado para todos os executores com valores. Para refazer um fechamento, cancele-o antes.`,
        );
      if (!groups.length)
        throw new BusinessException(
          CommonErrorCodes.FINANCE_NOTHING_TO_CLOSE,
          `Não há documentos aprovados pelo cliente com valor definido até ${monthLabel(dto.month)} para fechar.`,
        );
      const result: { id: string; partnerId: string; totalCents: number; count: number }[] = [];
      for (const g of groups) {
        if (g.totalCents > INT_MAX)
          throw new BusinessException(
            CommonErrorCodes.VALIDATION_FAILED,
            `O total de ${g.name} passa do limite de um fechamento.`,
          );
        const payout = await manager.getRepository(Payout).save(
          manager.getRepository(Payout).create({
            partnerId: g.partnerId,
            month: dto.month,
            paidOn: dto.paidOn,
            totalCents: g.totalCents,
            itemsCount: g.items.length,
            notes: dto.notes ?? null,
          }),
        );
        await manager.getRepository(PayoutItem).insert(
          g.items.map((i) => ({
            payoutId: payout.id,
            activityId: i.activity_id,
            amountCents: i.amount_cents,
          })),
        );
        await this.notifications.notifyPartner(
          manager,
          g.partnerId,
          {
            kind: 'PAYOUT',
            title: 'Pagamento registrado',
            body: `Fechamento de ${monthLabel(dto.month)}: ${formatBrl(g.totalCents)} por ${g.items.length} documento(s), pago em ${formatDateBr(dto.paidOn)}.`,
            link: '/parceiro/painel',
          },
          outbox,
        );
        result.push({
          id: payout.id,
          partnerId: g.partnerId,
          totalCents: g.totalCents,
          count: g.items.length,
        });
      }
      await this.audit.record(
        'finance.close',
        'payout',
        null,
        { month: dto.month, paidOn: dto.paidOn, payouts: result.length },
        manager,
      );
      return result;
    });
    await this.notifications.flush(outbox);
    return {
      month: dto.month,
      payouts: created.length,
      totalCents: created.reduce((acc, p) => acc + p.totalCents, 0),
    };
  }

  async cancel(id: string, dto: CancelPayoutDto) {
    const outbox: Outbox = [];
    await withTransaction(this.ds, async (manager) => {
      await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended('finance:closing', 0))`);
      const payout = await manager.getRepository(Payout).findOneBy({ id });
      if (!payout) throw new ResourceNotFoundException('Fechamento');
      await manager.getRepository(Payout).update(id, { cancelReason: dto.reason });
      await manager.getRepository(PayoutItem).softDelete({ payoutId: id });
      await manager.getRepository(Payout).softDelete(id);
      await this.notifications.notifyPartner(
        manager,
        payout.partnerId,
        {
          kind: 'PAYOUT',
          title: 'Fechamento cancelado',
          body: `O fechamento de ${monthLabel(payout.month)} (${formatBrl(payout.totalCents)}) foi cancelado: ${dto.reason}. Os documentos voltaram para "a receber".`,
          link: '/parceiro/painel',
        },
        outbox,
      );
      await this.audit.record(
        'finance.cancel',
        'payout',
        id,
        { month: payout.month, partnerId: payout.partnerId, reason: dto.reason },
        manager,
      );
    });
    await this.notifications.flush(outbox);
  }

  /** Closings, newest month first. `partnerId` scopes an executor; `id` picks one closing. */
  async payouts(q: PayoutListQuery, partnerId?: string, id?: string) {
    const where = ['po.deleted_at IS NULL'];
    const params: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (partnerId) add('po.partner_id = ?', partnerId);
    else if (q.partnerId) add('po.partner_id = ?', q.partnerId);
    if (q.month) add('po.month = ?', q.month);
    if (id) add('po.id = ?', id);
    const rows: {
      id: string;
      partner_id: string;
      partner_name: string;
      month: string;
      paid_on: string;
      total_cents: number;
      items_count: number;
      notes: string | null;
      created_at: Date;
    }[] = await this.ds.query(
      `SELECT po.id, po.partner_id, pa.name AS partner_name, po.month, to_char(po.paid_on, 'YYYY-MM-DD') AS paid_on,
              po.total_cents, po.items_count, po.notes, po.created_at
         FROM payouts po JOIN partners pa ON pa.id = po.partner_id
        WHERE ${where.join(' AND ')}
        ORDER BY po.month DESC, pa.name LIMIT 500`,
      params,
    );
    return {
      items: rows.map((r) => ({
        id: r.id,
        partner: { id: r.partner_id, name: r.partner_name },
        month: r.month,
        paidOn: r.paid_on,
        totalCents: r.total_cents,
        itemsCount: r.items_count,
        notes: r.notes,
        createdAt: r.created_at,
      })),
    };
  }

  /** One closing with its documents. Executors only reach their own. */
  async payout(id: string, user: ClsUser) {
    const own = user.role === UserRole.PARTNER;
    if (own && !user.partnerId) throw new ResourceNotFoundException('Fechamento');
    const [head] = (await this.payouts({}, own ? user.partnerId! : undefined, id)).items;
    if (!head) throw new ResourceNotFoundException('Fechamento');
    const items = await this.itemsOf(id);
    return { ...head, items: items.map((i) => this.itemView(i, own)) };
  }

  /** CSV of every document paid in the closings of `month` (opens in Excel). */
  async exportMonth(month: string) {
    const rows: (ItemRow & { partner_name: string; document: string | null; paid_on: string })[] =
      await this.ds.query(
        `SELECT pa.name AS partner_name, COALESCE(pa.document, c.document) AS document, to_char(po.paid_on, 'YYYY-MM-DD') AS paid_on,
                s.site_code, dt.name AS deliverable, pr.name AS project_name, pr.nickname, pr.confidential,
                a.client_approved_at, pi.amount_cents
           FROM payouts po
           JOIN partners pa ON pa.id = po.partner_id
           LEFT JOIN companies c ON c.id = pa.company_id
           JOIN payout_items pi ON pi.payout_id = po.id AND pi.deleted_at IS NULL
           JOIN activities a ON a.id = pi.activity_id
           JOIN sites s ON s.id = a.site_id
           JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
           JOIN projects pr ON pr.id = a.project_id
          WHERE po.deleted_at IS NULL AND po.month = $1
          ORDER BY pa.name, pr.name, s.site_code, dt.name`,
        [month],
      );
    return toCsv(
      [
        'Executor',
        'CNPJ',
        'Projeto',
        'Site',
        'Documento',
        'Aprovado pelo cliente em',
        'Valor (R$)',
        'Pago em',
      ],
      rows.map((r) => [
        r.partner_name,
        r.document,
        r.project_name,
        r.site_code,
        r.deliverable,
        r.client_approved_at ? formatDateBr(this.localDate(r.client_approved_at)) : '',
        centsToDecimal(r.amount_cents),
        formatDateBr(r.paid_on),
      ]),
    );
  }

  // --- executor ---

  /** The executor's own panel: money (forecast, to receive, received) and work in numbers. */
  async mine(user: ClsUser) {
    const partnerId = user.partnerId;
    if (!partnerId) throw new ResourceNotFoundException('Executor');
    const today = todaySaoPaulo();
    const [forecast]: { cents: string; n: number; unpriced: number }[] = await this.ds.query(
      `SELECT COALESCE(SUM(pd.price_cents), 0)::text AS cents, COUNT(*)::int AS n,
              COUNT(*) FILTER (WHERE pd.price_cents = 0)::int AS unpriced
         ${FORECAST_FROM} AND a.partner_id = $1`,
      [partnerId],
    );
    const receivable = await this.receivableRows(this.ds.manager, 'a.partner_id = $1', [partnerId]);
    const [paid]: { cents: string }[] = await this.ds.query(
      `SELECT COALESCE(SUM(total_cents), 0)::text AS cents FROM payouts WHERE partner_id = $1 AND deleted_at IS NULL`,
      [partnerId],
    );
    const [work]: {
      todo: number;
      late: number;
      in_review: number;
      with_client: number;
      client_approved: number;
      approved_this_month: number;
    }[] = await this.ds.query(
      `SELECT COUNT(*) FILTER (WHERE a.state IN ('TODO','IN_PROGRESS'))::int AS todo,
              COUNT(*) FILTER (WHERE a.state IN ('TODO','IN_PROGRESS') AND ${overdueSql('$2')})::int AS late,
              COUNT(*) FILTER (WHERE a.state IN ('DELIVERED','IN_REVIEW'))::int AS in_review,
              COUNT(*) FILTER (WHERE a.state IN ('APPROVED','SENT_TO_CLIENT'))::int AS with_client,
              COUNT(*) FILTER (WHERE a.state = 'CLIENT_APPROVED')::int AS client_approved,
              COUNT(*) FILTER (WHERE a.state = 'CLIENT_APPROVED'
                AND to_char(a.client_approved_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') = $3)::int AS approved_this_month
         FROM activities a
         JOIN projects pr ON pr.id = a.project_id AND pr.deleted_at IS NULL
        WHERE a.deleted_at IS NULL AND a.partner_id = $1`,
      [partnerId, today, today.slice(0, 7)],
    );
    const payouts = await this.payouts({}, partnerId);
    return {
      money: {
        forecastCents: Number(forecast.cents),
        forecastCount: forecast.n,
        /** Assigned documents whose price is not set yet (they count as zero). */
        forecastUnpriced: forecast.unpriced,
        receivableCents: receivable.reduce((acc, r) => acc + r.amount_cents, 0),
        receivableCount: receivable.length,
        receivedCents: Number(paid.cents),
      },
      work: {
        todo: work.todo,
        late: work.late,
        inReview: work.in_review,
        withClient: work.with_client,
        clientApproved: work.client_approved,
        approvedThisMonth: work.approved_this_month,
      },
      receivable: receivable.slice(0, 200).map((r) => this.itemView(r, true)),
      payouts: payouts.items.map((p) => ({
        id: p.id,
        month: p.month,
        paidOn: p.paidOn,
        totalCents: p.totalCents,
        itemsCount: p.itemsCount,
      })),
    };
  }

  // --- helpers ---

  private ensureClosable(month: string) {
    if (month > this.currentMonth())
      throw new BusinessException(
        CommonErrorCodes.FINANCE_MONTH_OPEN,
        'Só é possível fechar meses até o mês atual.',
      );
  }

  private localDate(d: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
  }

  private itemView(r: ItemRow, forPartner: boolean) {
    return {
      activityId: r.activity_id,
      siteCode: r.site_code,
      deliverable: r.deliverable,
      project: forPartner && r.confidential ? r.nickname : r.project_name,
      clientApprovedAt: r.client_approved_at,
      amountCents: r.amount_cents,
    };
  }

  private receivableRows(
    manager: EntityManager,
    extra: string,
    params: unknown[],
  ): Promise<ItemRow[]> {
    return manager.query(
      `SELECT a.id AS activity_id, a.partner_id, s.site_code, dt.name AS deliverable,
              pr.name AS project_name, pr.nickname, pr.confidential, a.client_approved_at,
              pd.price_cents AS amount_cents
         ${RECEIVABLE_FROM.replace(
           'JOIN project_deliverables pd ON pd.id = a.project_deliverable_id',
           `JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
            JOIN projects pr ON pr.id = a.project_id
            JOIN sites s ON s.id = a.site_id
            JOIN deliverable_types dt ON dt.id = a.deliverable_type_id`,
         )}
          AND ${extra}
        ORDER BY a.client_approved_at, s.site_code, dt.name`,
      params,
    );
  }

  private async itemsOf(payoutId: string): Promise<ItemRow[]> {
    return this.ds.query(
      `SELECT a.id AS activity_id, a.partner_id, s.site_code, dt.name AS deliverable,
              pr.name AS project_name, pr.nickname, pr.confidential, a.client_approved_at,
              pi.amount_cents
         FROM payout_items pi
         JOIN activities a ON a.id = pi.activity_id
         JOIN sites s ON s.id = a.site_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
         JOIN projects pr ON pr.id = a.project_id
        WHERE pi.payout_id = $1 AND pi.deleted_at IS NULL
        ORDER BY pr.name, s.site_code, dt.name`,
      [payoutId],
    );
  }

  /**
   * Priced, unpaid documents approved by the client up to `month`, grouped by executor. Executors
   * already closed in `month` are left out (their new documents go to the next closing).
   */
  private async closingGroups(manager: EntityManager, month: string) {
    const rows = await this.receivableRows(
      manager,
      `pd.price_cents > 0 AND ${APPROVED_UNTIL_MONTH}
          AND NOT EXISTS (SELECT 1 FROM payouts po WHERE po.partner_id = a.partner_id AND po.month = $1 AND po.deleted_at IS NULL)`,
      [month],
    );
    const names: { id: string; name: string }[] = rows.length
      ? await manager.query(`SELECT id, name FROM partners WHERE id = ANY($1)`, [
          [...new Set(rows.map((r) => r.partner_id))],
        ])
      : [];
    return names
      .map((n) => {
        const items = rows.filter((r) => r.partner_id === n.id);
        return {
          partnerId: n.id,
          name: n.name,
          items,
          totalCents: items.reduce((acc, i) => acc + i.amount_cents, 0),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
}
