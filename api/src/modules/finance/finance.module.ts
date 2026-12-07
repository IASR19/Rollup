import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Payout, PayoutItem } from './entities/payout.entities';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  imports: [TypeOrmModule.forFeature([Payout, PayoutItem])],
  controllers: [FinanceController],
  providers: [FinanceService],
})
export class FinanceModule {}
