import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { ClsUser } from '../../common/types/cls-user';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { dueDateSql, overdueSql } from '../activities/activity.sql';
import { CatalogService } from '../catalog/catalog.service';
import { MailMessage, MailService } from '../mail/mail.service';
import { Notification } from './entities/notification.entity';

export interface NotificationInput {
  kind: string;
  title: string;
  body?: string | null;
  /** App path, e.g. /parceiro/atividades/<id>. */
  link?: string | null;
}

/** E-mails collected inside a transaction and sent only after it commits. */
export type Outbox = MailMessage[];

interface Recipient {
  id: string;
  email: string;
  name: string;
}

/** At most this many tasks per section of the digest; the rest is summed up in one line. */
const DIGEST_MAX_TASKS = 15;

/** "Title" + one bullet per task (site, document, project, deadline), cut at DIGEST_MAX_TASKS. */
export function taskLines<T extends { site_code: string; deliverable: string; project: string }>(
  title: string,
  list: T[],
  when: (t: T) => string,
): string[] {
  if (!list.length) return [];
  const shown = list
    .slice(0, DIGEST_MAX_TASKS)
    .map((t) => `• ${t.site_code} · ${t.deliverable} (${t.project}): ${when(t)}`);
  const rest = list.length - shown.length;
  return [title, ...shown, ...(rest > 0 ? [`• e mais ${rest}`] : []), ''];
}

/**
 * In-app notifications (the bell) and e-mail. Rows are written in the caller's transaction;
 * e-mails go to an outbox the caller sends after commit (a rolled-back action never e-mails).
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly appUrl: string;

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly mail: MailService,
    private readonly catalog: CatalogService,
    config: ConfigService,
  ) {
    this.appUrl = (config.get<string>('APP_URL') || 'http://localhost:5173').replace(/\/+$/, '');
  }

  partnerUsers(manager: EntityManager, partnerId: string): Promise<Recipient[]> {
    return manager.query(
      `SELECT u.id, u.email, u.name FROM users u JOIN partners p ON p.id = u.partner_id
        WHERE u.partner_id = $1 AND u.active = true AND u.deleted_at IS NULL AND p.active = true`,
      [partnerId],
    );
  }

  adminUsers(manager: EntityManager): Promise<Recipient[]> {
    return manager.query(
      `SELECT id, email, name FROM users WHERE role = 'ADMIN' AND active = true AND deleted_at IS NULL`,
    );
  }

  /** Writes one notification per recipient; with `email`, queues the same message by e-mail. */
  async notify(
    manager: EntityManager,
    recipients: Recipient[],
    n: NotificationInput,
    outbox?: Outbox,
  ) {
    if (!recipients.length) return;
    await manager.getRepository(Notification).insert(
      recipients.map((r) => ({
        userId: r.id,
        kind: n.kind,
        title: n.title,
        body: n.body ?? null,
        link: n.link ?? null,
      })),
    );
    if (outbox)
      for (const r of recipients)
        outbox.push({
          to: r.email,
          subject: `Rollup — ${n.title}`,
          text: [
            `Olá, ${r.name.split(' ')[0]}.`,
            '',
            n.title,
            n.body ?? '',
            '',
            n.link ? `Abrir no Rollup: ${this.appUrl}${n.link}` : '',
          ]
            .filter((l, i, all) => l !== '' || all[i - 1] !== '')
            .join('\n'),
        });
  }

  async notifyPartner(
    manager: EntityManager,
    partnerId: string | null,
    n: NotificationInput,
    outbox?: Outbox,
  ) {
    if (!partnerId) return;
    await this.notify(manager, await this.partnerUsers(manager, partnerId), n, outbox);
  }

  async notifyAdmins(
    manager: EntityManager,
    n: NotificationInput,
    outbox?: Outbox,
    exceptUserId?: string,
  ) {
    const admins = (await this.adminUsers(manager)).filter((a) => a.id !== exceptUserId);
    await this.notify(manager, admins, n, outbox);
  }

  /** Sends queued e-mails (never throws; failures are logged by the mail service). */
  async flush(outbox: Outbox) {
    for (const m of outbox) await this.mail.send(m);
  }

  // --- the bell ---

  async list(user: ClsUser, unreadOnly = false) {
    const rows: {
      id: string;
      kind: string;
      title: string;
      body: string | null;
      link: string | null;
      read_at: Date | null;
      created_at: Date;
    }[] = await this.ds.query(
      `SELECT id, kind, title, body, link, read_at, created_at FROM notifications
          WHERE user_id = $1 ${unreadOnly ? 'AND read_at IS NULL' : ''}
          ORDER BY created_at DESC LIMIT 50`,
      [user.id],
    );
    const [{ n }]: { n: number }[] = await this.ds.query(
      `SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [user.id],
    );
    return {
      unread: n,
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        link: r.link,
        readAt: r.read_at,
        createdAt: r.created_at,
      })),
    };
  }

  async markRead(user: ClsUser, ids: string[] | 'all') {
    if (ids === 'all')
      await this.ds.query(
        `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`,
        [user.id],
      );
    else if (ids.length)
      await this.ds.query(
        `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2) AND read_at IS NULL`,
        [user.id, ids],
      );
    return this.list(user);
  }

  // --- daily digest (cron) ---

  /**
   * One e-mail per person with what needs attention today. Executors: each of their own late tasks
   * and each task due within the warning window (site, document, project, date), plus rework and
   * open issues. Admins: deliveries waiting for
   * review, late work and open issues. Nobody gets an empty digest.
   */
  async dailyDigest() {
    const settings = await this.catalog.settings();
    if (!settings.dailyDigestEnabled) return { sent: 0, skipped: 'disabled' as const };
    const today = todaySaoPaulo();
    const warn = settings.deadlineWarningDays;
    const outbox: Outbox = [];
    // Once a day, even if the cron fires twice.
    const already: unknown[] = await this.ds.query(
      `SELECT 1 FROM notifications WHERE kind = 'DIGEST' AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date = $1::date LIMIT 1`,
      [today],
    );
    if (already.length) return { sent: 0, skipped: 'already-sent' as const };

    // What each executor has to act on (assigned, released, not delivered yet), one row per task.
    const tasks: {
      id: string;
      partner_id: string;
      site_code: string;
      deliverable: string;
      project: string;
      due: string;
      days: number;
    }[] = await this.ds.query(
      `SELECT a.id, a.partner_id, s.site_code, dt.name AS deliverable, pr.nickname AS project,
              to_char(${dueDateSql()}, 'DD/MM') AS due, (${dueDateSql()} - $1::date)::int AS days
         FROM activities a
         JOIN projects pr ON pr.id = a.project_id AND pr.active = true
         JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE a.deleted_at IS NULL AND a.partner_id IS NOT NULL
          AND a.state IN ('TODO','IN_PROGRESS') AND a.delivery_released_at IS NOT NULL
          AND ${dueDateSql()} <= $1::date + $2::int
        ORDER BY ${dueDateSql()}, s.site_code, dt.name`,
      [today, warn],
    );
    const others: { partner_id: string; rework: number; issues: number }[] = await this.ds.query(
      `SELECT p.id AS partner_id,
              (SELECT COUNT(*)::int FROM activities a JOIN projects pr ON pr.id = a.project_id AND pr.active = true
                WHERE a.partner_id = p.id AND a.deleted_at IS NULL AND a.rework_source IS NOT NULL
                  AND a.state IN ('TODO','IN_PROGRESS')) AS rework,
              (SELECT COUNT(*)::int FROM issues i JOIN activities ia ON ia.id = i.activity_id
                WHERE ia.partner_id = p.id AND i.status = 'OPEN' AND i.owner = 'PARTNER' AND i.deleted_at IS NULL) AS issues
         FROM partners p WHERE p.active = true AND p.deleted_at IS NULL`,
    );
    const partnerIds = new Set([
      ...tasks.map((t) => t.partner_id),
      ...others.filter((o) => o.rework || o.issues).map((o) => o.partner_id),
    ]);
    await this.ds.transaction(async (manager) => {
      for (const partnerId of partnerIds) {
        const mine = tasks.filter((t) => t.partner_id === partnerId);
        const extra = others.find((o) => o.partner_id === partnerId);
        const late = mine.filter((t) => t.days < 0);
        const soon = mine.filter((t) => t.days >= 0);
        const counts = [
          extra?.rework ? `• ${extra.rework} documento(s) devolvido(s) para correção` : '',
          extra?.issues ? `• ${extra.issues} pendência(s) aguardando você` : '',
        ].filter(Boolean);
        const lines = [
          ...taskLines(`Atrasadas (${late.length})`, late, (t) => `venceu em ${t.due}`),
          ...taskLines(`Vencendo nos próximos ${warn} dia(s) (${soon.length})`, soon, (t) =>
            t.days === 0
              ? 'vence hoje'
              : t.days === 1
                ? `vence amanhã, ${t.due}`
                : `vence em ${t.due}`,
          ),
          ...counts,
        ];
        await this.notify(
          manager,
          await this.partnerUsers(manager, partnerId),
          {
            kind: 'DIGEST',
            title: 'Resumo do dia',
            body: lines.join('\n').trim(),
            link: mine.length === 1 ? `/parceiro/atividades/${mine[0].id}` : '/parceiro',
          },
          outbox,
        );
      }

      const [admin]: { waiting: number; overdue: number; issues: number }[] = await manager.query(
        `SELECT COUNT(*) FILTER (WHERE a.state IN ('DELIVERED','IN_REVIEW'))::int AS waiting,
                COUNT(*) FILTER (WHERE ${overdueSql('$1')})::int AS overdue,
                (SELECT COUNT(*)::int FROM issues WHERE status = 'OPEN' AND deleted_at IS NULL) AS issues
           FROM activities a JOIN projects pr ON pr.id = a.project_id AND pr.active = true
          WHERE a.deleted_at IS NULL`,
        [today],
      );
      if (admin.waiting || admin.overdue || admin.issues) {
        const lines = [
          admin.waiting && `• ${admin.waiting} entrega(s) aguardando revisão`,
          admin.overdue && `• ${admin.overdue} atividade(s) atrasada(s)`,
          admin.issues && `• ${admin.issues} pendência(s) em aberto`,
        ].filter(Boolean);
        await this.notifyAdmins(
          manager,
          { kind: 'DIGEST', title: 'Resumo do dia', body: lines.join('\n'), link: '/admin/quadro' },
          outbox,
        );
      }
    });
    await this.flush(outbox);
    this.logger.log(`daily digest: ${outbox.length} e-mail(s)`);
    return { sent: outbox.length };
  }
}
