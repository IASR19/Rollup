import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AiClient, FakeAiClient } from './ai-client';
import { AI_CLIENT, AiReviewProcessor, REPORT_CONVERTER } from './ai-review.processor';
import { FakeConverter, ReportConverter } from './report-converter';
import { WorkerModule } from './worker.module';

const DEFAULT_POLL_SECONDS = 10;

function pollMs(): number {
  const seconds = Number(process.env.WORKER_POLL_SECONDS);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_POLL_SECONDS) * 1000;
}

/**
 * Analysis service (AI pre-review). Processes the queue until it is empty, then waits
 * WORKER_POLL_SECONDS. Each pass also fails stale requests (timeout), inside `processNext`.
 * SIGTERM/SIGINT end the loop after the analysis in progress. In production (NODE_ENV=production)
 * it refuses to start with the fake AI client or the fake converter.
 */
async function bootstrap() {
  const logger = new Logger('Worker');
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: ['error', 'warn', 'log'],
  });
  const processor = app.get(AiReviewProcessor);
  const interval = pollMs();

  let stopping = false;
  let wake: (() => void) | null = null;
  const stop = (signal: string) => {
    if (stopping) return;
    logger.log(`${signal}: stopping after the analysis in progress`);
    stopping = true;
    wake?.();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));

  // Which drivers are in use (never the key itself).
  const aiKind = app.get<AiClient>(AI_CLIENT) instanceof FakeAiClient ? 'fake' : 'anthropic';
  const converterKind =
    app.get<ReportConverter>(REPORT_CONVERTER) instanceof FakeConverter ? 'fake' : 'libreoffice';
  logger.log(`AI client: ${aiKind}; report converter: ${converterKind}`);
  // In production a fake would use up each executor's only review with a made-up result: refuse
  // to start (the deploy fails loudly instead of the reviews failing silently).
  if (process.env.NODE_ENV === 'production' && (aiKind === 'fake' || converterKind === 'fake')) {
    if (aiKind === 'fake')
      logger.error(
        'FAKE AI CLIENT IN PRODUCTION: refusing to start (set ANTHROPIC_API_KEY and AI_REVIEW_DRIVER=anthropic)',
      );
    if (converterKind === 'fake')
      logger.error(
        'FAKE REPORT CONVERTER IN PRODUCTION: refusing to start (set REPORT_CONVERTER=libreoffice)',
      );
    await app.close();
    process.exit(1);
  }

  logger.log(`analysis service started (poll every ${interval / 1000}s)`);
  while (!stopping) {
    let outcome: Awaited<ReturnType<AiReviewProcessor['processNext']>> = 'idle';
    try {
      outcome = await processor.processNext();
    } catch (err) {
      // Database or similar: logged without details (no document content), retried next poll.
      logger.error(`queue pass failed: ${err instanceof Error ? err.name : 'unknown error'}`);
    }
    if (outcome !== 'idle' || stopping) continue;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, interval);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    wake = null;
  }

  await app.close();
  logger.log('analysis service stopped');
}

bootstrap().catch((err: unknown) => {
  new Logger('Worker').error(
    `failed to start: ${err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error'}`,
  );
  process.exit(1);
});
