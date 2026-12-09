import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClsModule } from 'nestjs-cls';

import { CommonModule } from '../common/common.module';
import { createBaseDbOptions } from '../config/database.config';
import { ActivitiesModule } from '../modules/activities/activities.module';
import { AiReviewsModule } from '../modules/ai-reviews/ai-reviews.module';
import { AuditModule } from '../modules/audit/audit.module';
import { CatalogModule } from '../modules/catalog/catalog.module';
import { ChatModule } from '../modules/chat/chat.module';
import { FilesModule } from '../modules/files/files.module';
import { MailModule } from '../modules/mail/mail.module';
import { NotificationsModule } from '../modules/notifications/notifications.module';
import { ProjectsModule } from '../modules/projects/projects.module';
import { ReviewsModule } from '../modules/reviews/reviews.module';
import { createAiClient } from './ai-client';
import { AI_CLIENT, AiReviewProcessor, REPORT_CONVERTER } from './ai-review.processor';
import { CHAT_CONVERSION_TIMEOUT_MS, CHAT_CONVERTER, ChatProcessor } from './chat.processor';
import { WorkerDbLogger } from './db-logger';
import {
  CONVERSION_TIMEOUT_MS,
  FakeConverter,
  LibreOfficeConverter,
  ReportConverter,
} from './report-converter';

/** REPORT_CONVERTER: libreoffice (default) | fake. */
function createConverter(config: ConfigService, timeoutMs: number): ReportConverter {
  const driver = config.get<string>('REPORT_CONVERTER') || 'libreoffice';
  if (driver === 'fake') return new FakeConverter();
  if (driver !== 'libreoffice')
    throw new Error(`Unknown REPORT_CONVERTER "${driver}" (use libreoffice or fake)`);
  return new LibreOfficeConverter(undefined, undefined, timeoutMs);
}

/**
 * The analysis service (Railway): no HTTP, only the queues of AI pre-reviews and Rollup Bot. Reuses the API's
 * entities, storage, notifications and the pipeline transition (for the automatic delivery).
 * It imports both AiReviewsModule and ActivitiesModule (AiReviewsModule cannot import
 * ActivitiesModule: ActivitiesModule already depends on it).
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    // No requests here: the CLS context is opened by the processor for the automatic delivery.
    ClsModule.forRoot({ global: true }),
    // Every entity (by the glob of createBaseDbOptions), not `autoLoadEntities`: this context does
    // not import every feature module, and the relations (Activity → Site…) need them all.
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      // Errors only, through a logger that never prints query parameters (document content).
      useFactory: (config: ConfigService) => ({
        ...createBaseDbOptions((key) => config.get<string>(key)),
        logging: ['error', 'warn'],
        logger: new WorkerDbLogger(),
      }),
    }),
    CommonModule,
    AuditModule,
    MailModule,
    NotificationsModule,
    CatalogModule,
    FilesModule,
    ReviewsModule,
    ProjectsModule,
    AiReviewsModule,
    ActivitiesModule,
    ChatModule,
  ],
  providers: [
    AiReviewProcessor,
    ChatProcessor,
    // AI_REVIEW_DRIVER: fake | anthropic (throws without the key) | empty (Claude with a key).
    { provide: AI_CLIENT, useFactory: () => createAiClient(process.env) },
    {
      provide: REPORT_CONVERTER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => createConverter(config, CONVERSION_TIMEOUT_MS),
    },
    {
      provide: CHAT_CONVERTER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => createConverter(config, CHAT_CONVERSION_TIMEOUT_MS),
    },
  ],
})
export class WorkerModule {}
