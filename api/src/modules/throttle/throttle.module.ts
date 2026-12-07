import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ThrottleCounter } from './entities/throttle-counter.entity';
import { PostgresThrottlerStorage } from './postgres-throttler.storage';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([ThrottleCounter])],
  providers: [PostgresThrottlerStorage],
  exports: [PostgresThrottlerStorage],
})
export class ThrottleModule {}
