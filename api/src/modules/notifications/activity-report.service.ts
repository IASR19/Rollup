import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { addCalendarDays, mondayOf, todaySaoPaulo } from '../../shared/helpers/business-days';
import { overdueSql } from '../activities/activity.sql';
import {
  buildActivityReport,
  REPORT_ACTIONS,
  ReportEvent,
  ReportSnapshot,
} from './activity-report.rules';
import { NotificationsService, Outbox } from './notifications.service';

/**
 * Daily and weekly activity reports to the admins who have them on (Notificações page). Sent by
 * the morning cron about the period that has just closed, so nothing done late in the day is
 * left out: every day about yesterday; on Mondays also about last week, Monday to Sunday. The
 * weekly one can also be sent by hand (Usuários page), about the last 7 days up to now,
 * and the very first one goes out right after the deploy that brought it (sendFirstWeekly).
 */
@Injectable()
export class ActivityReportService {
  private readonly logger = new Logger(ActivityReportService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  async sendDue(today = todaySaoPaulo()) {
    const yesterday = addCalendarDays(today, -1);
    const outbox: Outbox = [];
    const sent = await this.ds.transaction(async (manager) => {
      const daily = await this.send(manager, 'DAILY', yesterday, yesterday, today, outbox);
      const weekly =
        mondayOf(today) === today || (await this.neverSentWeekly(manager))
          ? await this.send(manager, 'WEEKLY', addCalendarDays(today, -7), yesterday, today, outbox)
          : 0;
      return { daily, weekly };
    });
    await this.notifications.flush(outbox);
    this.logger.log(`activity reports: ${sent.daily} daily, ${sent.weekly} weekly`);
    return sent;
  }

  /** First run ever: the admins do not wait for Monday to get their first weekly report. */
  private async neverSentWeekly(manager: EntityManager): Promise<boolean> {
    const rows: unknown[] = await manager.query(
      `SELECT 1 FROM notifications WHERE kind = 'WEEKLY_REPORT' LIMIT 1`,
    );
    return !rows.length;
  }

  /**
   * Called by the deploy workflow once the new version is live: sends the weekly report only if
   * none was ever sent, so later deploys (or anyone calling it) do nothing. Counts only: the
   * route is public.
   */
  async sendFirstWeekly() {
    const { recipients } = await this.sendWeeklyNow({ onlyFirst: true });
    const sent = recipients.filter((r) => r.emailSent).length;
    return { recipients: recipients.length, emailsSent: sent };
  }

  /**
   * Sent by hand by an admin: the last 7 days, today included (on a Monday, the week that has just
   * ended), to every admin with the weekly report on, even if they already got one. Says who the
   * e-mail did not reach.
   */
  async sendWeeklyNow(opts: { onlyFirst?: boolean; today?: string } = {}) {
    const today = opts.today ?? todaySaoPaulo();
    const to = mondayOf(today) === today ? addCalendarDays(today, -1) : today;
    const from = addCalendarDays(to, -6);
    const outbox: Outbox = [];
    const recipients = await this.ds.transaction(async (manager) => {
      if (opts.onlyFirst) {
        // Two calls at once: the second waits here and then finds the first one's report.
        await manager.query(`SELECT pg_advisory_xact_lock(hashtext('first-weekly-report'))`);
        if (!(await this.neverSentWeekly(manager))) return [];
      }
      const wanted = await this.notifications.adminUsers(manager, 'weeklyReport');
      const report = buildActivityReport(
        'WEEKLY',
        from,
        to,
        await this.events(manager, from, to),
        await this.snapshot(manager, today),
      );
      if (!report) return [];
      await this.notifications.notify(
        manager,
        wanted,
        { kind: 'WEEKLY_REPORT', ...report, link: '/admin/quadro' },
        outbox,
      );
      return wanted;
    });
    const failed = new Set(await this.notifications.flush(outbox));
    return {
      recipients: recipients.map((r) => ({
        id: r.id,
        name: r.name,
        emailSent: !failed.has(r.email),
      })),
    };
  }

  private async send(
    manager: EntityManager,
    kind: 'DAILY' | 'WEEKLY',
    from: string,
    to: string,
    today: string,
    outbox: Outbox,
  ): Promise<number> {
    const notice = `${kind}_REPORT`;
    const wanted = await this.notifications.adminUsers(
      manager,
      kind === 'DAILY' ? 'dailyReport' : 'weeklyReport',
    );
    if (!wanted.length) return 0;
    // Once a day per person, even if the cron fires twice. The weekly one is also skipped for who
    // got it yesterday (sent by hand or by the deploy on a Sunday): it would be the same week.
    const since = kind === 'WEEKLY' ? addCalendarDays(today, -1) : today;
    const already: { user_id: string }[] = await manager.query(
      `SELECT user_id FROM notifications
        WHERE kind = $1 AND created_at >= ($2::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'`,
      [notice, since],
    );
    const got = new Set(already.map((r) => r.user_id));
    const recipients = wanted.filter((r) => !got.has(r.id));
    if (!recipients.length) return 0;
    const report = buildActivityReport(
      kind,
      from,
      to,
      await this.events(manager, from, to),
      await this.snapshot(manager, today),
    );
    if (!report) return 0;
    await this.notifications.notify(
      manager,
      recipients,
      { kind: notice, ...report, link: '/admin/quadro' },
      outbox,
    );
    return recipients.length;
  }

  /**
   * What was done from `from` to `to`, once per activity, revision and action. A delivery and its
   * recall are the same line and the last one wins: a delivery taken back does not count.
   */
  private events(manager: EntityManager, from: string, to: string): Promise<ReportEvent[]> {
    return manager.query(
      `SELECT x.action, x.day, x.partner, x.site_code, x.deliverable, x.project
         FROM (
           SELECT DISTINCT ON (e.activity_id, e.revision, CASE WHEN e.action = 'RECALL' THEN 'DELIVER' ELSE e.action END)
                  e.action, to_char(e.created_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS day,
                  p.name AS partner, s.site_code, dt.name AS deliverable, pr.nickname AS project
             FROM activity_events e
             JOIN activities a ON a.id = e.activity_id AND a.deleted_at IS NULL
             JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
             JOIN projects pr ON pr.id = a.project_id
             JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
             LEFT JOIN partners p ON p.id = e.partner_id
            WHERE e.kind = 'STATE' AND e.action = ANY($3)
              AND e.created_at >= ($1::date)::timestamp AT TIME ZONE 'America/Sao_Paulo'
              AND e.created_at < ($2::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'
            ORDER BY e.activity_id, e.revision,
                     CASE WHEN e.action = 'RECALL' THEN 'DELIVER' ELSE e.action END, e.created_at DESC
         ) x
        WHERE x.action <> 'RECALL'
        ORDER BY x.partner NULLS LAST, x.site_code, x.deliverable`,
      [from, to, [...REPORT_ACTIONS.map((a) => a.action), 'RECALL']],
    );
  }

  private async snapshot(manager: EntityManager, today: string): Promise<ReportSnapshot> {
    const [row]: ReportSnapshot[] = await manager.query(
      `SELECT COUNT(*) FILTER (WHERE a.state IN ('DELIVERED','IN_REVIEW'))::int AS waiting,
              COUNT(*) FILTER (WHERE ${overdueSql('$1')})::int AS overdue,
              (SELECT COUNT(*)::int FROM issues WHERE status = 'OPEN' AND deleted_at IS NULL) AS issues
         FROM activities a JOIN projects pr ON pr.id = a.project_id AND pr.active = true
        WHERE a.deleted_at IS NULL`,
      [today],
    );
    return row;
  }
}
