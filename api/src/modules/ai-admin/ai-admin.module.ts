import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiAdminController } from './ai-admin.controller';
import { AiAdminSettingsService } from './ai-admin-settings.service';
import { AiAdminStatsService } from './ai-admin-stats.service';
import { AiCreditTopup } from './entities/ai-credit-topup.entity';
import { AiFindingTopic } from './entities/ai-finding-topic.entity';
import { AiUsageEntry } from './entities/ai-usage-entry.entity';

/** Gestão de IA (ADMIN): reads the AI ledger and topics; CatalogService (global) holds the settings row. */
@Module({
  imports: [TypeOrmModule.forFeature([AiCreditTopup, AiFindingTopic, AiUsageEntry])],
  controllers: [AiAdminController],
  providers: [AiAdminStatsService, AiAdminSettingsService],
})
export class AiAdminModule {}
