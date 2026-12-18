import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClsModule } from 'nestjs-cls';

import { CommonModule } from './common/common.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { ClsUserInterceptor } from './common/interceptors/cls-user.interceptor';
import { CsrfMiddleware } from './common/middleware/csrf.middleware';
import { createBaseDbOptions } from './config/database.config';
import { ActivitiesModule } from './modules/activities/activities.module';
import { AiAdminModule } from './modules/ai-admin/ai-admin.module';
import { AiReviewsModule } from './modules/ai-reviews/ai-reviews.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from './modules/auth/guards/permissions.guard';
import { AuxDocsModule } from './modules/aux-docs/aux-docs.module';
import { BoardModule } from './modules/board/board.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ChatModule } from './modules/chat/chat.module';
import { CronModule } from './modules/cron/cron.module';
import { EmailSignalModule } from './modules/email-signal/email-signal.module';
import { FilesModule } from './modules/files/files.module';
import { FinanceModule } from './modules/finance/finance.module';
import { IssuesModule } from './modules/issues/issues.module';
import { MailModule } from './modules/mail/mail.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PartnersModule } from './modules/partners/partners.module';
import { PmoModule } from './modules/pmo/pmo.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { SitesModule } from './modules/sites/sites.module';
import { PostgresThrottlerStorage } from './modules/throttle/postgres-throttler.storage';
import { ThrottleModule } from './modules/throttle/throttle.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    ClsModule.forRoot({ global: true, middleware: { mount: true } }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        ...createBaseDbOptions((key) => config.get<string>(key)),
        entities: undefined,
        autoLoadEntities: true,
      }),
    }),
    ThrottleModule,
    // Counters live in Postgres so the limits hold across serverless instances.
    ThrottlerModule.forRootAsync({
      inject: [PostgresThrottlerStorage],
      useFactory: (storage: PostgresThrottlerStorage) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
        storage,
      }),
    }),
    CommonModule,
    AuditModule,
    MailModule,
    NotificationsModule,
    AuthModule,
    UsersModule,
    CronModule,
    PartnersModule,
    AuxDocsModule,
    CatalogModule,
    FilesModule,
    ReviewsModule,
    ProjectsModule,
    SitesModule,
    FinanceModule,
    PmoModule,
    AiReviewsModule,
    ChatModule,
    AiAdminModule,
    EmailSignalModule,
    BoardModule,
    ActivitiesModule,
    IssuesModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: ClsUserInterceptor },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CsrfMiddleware).forRoutes('*path');
  }
}
