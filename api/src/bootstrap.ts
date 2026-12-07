import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

import { AppModule } from './app.module';
import { validationExceptionFactory } from './common/exceptions/validation.factory';
import { CSRF_HEADER } from './common/middleware/csrf.middleware';

/** Shared app configuration for the long-running server, the Vercel function and e2e tests. */
export function configureApp(app: INestApplication) {
  const config = app.get(ConfigService);
  const prefix = config.get<string>('API_PREFIX') ?? 'api';
  const express = app as NestExpressApplication;

  // Behind Vercel's proxy: use the client IP for rate limiting.
  express.set('trust proxy', 1);
  express.disable('x-powered-by');
  app.setGlobalPrefix(prefix);
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: (config.get<string>('CORS_ALLOWLIST') ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', CSRF_HEADER],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );

  if (config.get<string>('SWAGGER_ENABLED') === 'true') {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Rollup API')
        .setDescription('Rollup — controle do rollout de documentação de engenharia')
        .setVersion('0.1.0')
        .addBearerAuth()
        .addApiKey({ type: 'apiKey', in: 'header', name: CSRF_HEADER }, 'csrf')
        .build(),
    );
    SwaggerModule.setup(`${prefix}/docs`, app, document, {
      jsonDocumentUrl: `${prefix}/docs/swagger.json`,
    });
  }
  return app;
}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log'],
    bodyParser: true,
  });
  // Spreadsheet imports arrive as JSON rows (parsed in the browser); Vercel caps bodies at ~4.5 MB.
  app.useBodyParser('json', { limit: '4mb' });
  configureApp(app);
  return app;
}
