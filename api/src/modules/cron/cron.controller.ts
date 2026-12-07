import { Controller, Get, Headers, HttpStatus } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { AppException } from '../../common/exceptions';
import { Public } from '../auth/decorators/public.decorator';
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
  constructor(private readonly throttle: PostgresThrottlerStorage) {}

  @Get('daily')
  async daily(@Headers('authorization') authorization?: string) {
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

    const purgedRateLimitWindows = await this.throttle.purgeExpired();
    // --- add the project's periodic jobs here (e.g. expire pending holds) ---
    return { purgedRateLimitWindows };
  }
}
