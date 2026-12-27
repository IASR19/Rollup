import { Controller, Get, Headers, HttpStatus } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { AppException } from '../../common/exceptions';
import { Public } from '../auth/decorators/public.decorator';
import { FilesService } from '../files/files.service';
import { ActivityReportService } from '../notifications/activity-report.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PostgresThrottlerStorage } from '../throttle/postgres-throttler.storage';

/**
 * Periodic maintenance. Vercel Cron calls this with `Authorization: Bearer <CRON_SECRET>`
 * (schedule in the root vercel.json). Anything time-based must ALSO be enforced lazily inside the
 * transactions that depend on it — the cron is cleanup, never the only guarantee.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('cron')
export class CronController {
  constructor(
    private readonly throttle: PostgresThrottlerStorage,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
    private readonly reports: ActivityReportService,
  ) {}

  /**
   * Called by the deploy workflow when a new version is live. No secret on purpose (GitHub does not
   * have CRON_SECRET): it only ever acts once, when no weekly report was sent yet, and answers
   * with counts.
   */
  @Get('first-weekly-report')
  firstWeeklyReport() {
    return this.reports.sendFirstWeekly();
  }

  @Get('daily')
  async daily(@Headers('authorization') authorization?: string) {
    this.assertCron(authorization);
    const purgedRateLimitWindows = await this.throttle.purgeExpired();
    const abandonedUploads = await this.files.purgeStaleUploads();
    const digest = await this.notifications.dailyDigest();
    return { purgedRateLimitWindows, abandonedUploads, digest };
  }

  /**
   * Activity reports of the admins. A call of its own, after `daily`: neither the time nor a
   * failure of the executors' e-mails leaves the admins without theirs.
   */
  @Get('reports')
  sendReports(@Headers('authorization') authorization?: string) {
    this.assertCron(authorization);
    return this.reports.sendDue();
  }

  private assertCron(authorization?: string) {
    const secret = process.env.CRON_SECRET;
    const expected = `Bearer ${secret}`;
    const ok =
      Boolean(secret) &&
      typeof authorization === 'string' &&
      authorization.length === expected.length &&
      timingSafeEqual(Buffer.from(authorization), Buffer.from(expected));
    if (!ok)
      throw new AppException(
        HttpStatus.UNAUTHORIZED,
        CommonErrorCodes.UNAUTHORIZED,
        'Não autorizado.',
      );
  }
}
