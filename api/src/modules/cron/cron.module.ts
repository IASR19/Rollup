import { Module } from '@nestjs/common';

import { HealthController } from '../health/health.controller';
import { CronController } from './cron.controller';

@Module({
  controllers: [CronController, HealthController],
})
export class CronModule {}
