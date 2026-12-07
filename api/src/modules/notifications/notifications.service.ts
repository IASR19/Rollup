import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { ClsUser } from '../../common/types/cls-user';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { CLOSED_STATES_SQL, dueDateSql, overdueSql } from '../activities/activity.sql';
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
   * One e-mail per person with what needs attention today. Partners: late work, deadlines within
   * the warning window, rework and open issues of their company. Admins: deliveries waiting for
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

    const partners: {
      partner_id: string;
      overdue: number;
      due_soon: number;
      rework: number;
      issues: number;
    }[] = await this.ds.query(
      `SELECT a.partner_id,
              COUNT(*) FILTER (WHERE ${overdueSql('$1')})::int AS overdue,
              COUNT(*) FILTER (WHERE a.state IN ('TODO','IN_PROGRESS') AND a.delivery_released_at IS NOT NULL AND ${dueDateSql()} BETWEEN $1::date AND $1::date + $2::int)::int AS due_soon,
              COUNT(*) FILTER (WHERE a.rework_source IS NOT NULL AND a.state IN ('TODO','IN_PROGRESS'))::int AS rework,
              (SELECT COUNT(*)::int FROM issues i JOIN activities ia ON ia.id = i.activity_id
                WHERE ia.partner_id = a.partner_id AND i.status = 'OPEN' AND i.owner = 'PARTNER' AND i.deleted_at IS NULL) AS issues
         FROM activities a JOIN projects pr ON pr.id = a.project_id AND pr.active = true
        WHERE a.deleted_at IS NULL AND a.partner_id IS NOT NULL AND a.state NOT IN ${CLOSED_STATES_SQL}
        GROUP BY a.partner_id`,
      [today, warn],
    );
    await this.ds.transaction(async (manager) => {
      for (const p of partners) {
        if (!p.overdue && !p.due_soon && !p.rework && !p.issues) continue;
        const lines = [
          p.overdue && `• ${p.overdue} atividade(s) atrasada(s)`,
          p.due_soon && `• ${p.due_soon} com prazo nos próximos ${warn} dia(s)`,
          p.rework && `• ${p.rework} documento(s) devolvido(s) para correção`,
          p.issues && `• ${p.issues} pendência(s) aguardando você`,
        ].filter(Boolean);
        await this.notify(
          manager,
          await this.partnerUsers(manager, p.partner_id),
          { kind: 'DIGEST', title: 'Resumo do dia', body: lines.join('\n'), link: '/parceiro' },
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
