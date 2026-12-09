import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AiClient, FakeAiClient } from './ai-client';
import { AI_CLIENT, AiReviewProcessor, REPORT_CONVERTER } from './ai-review.processor';
import { ChatProcessor } from './chat.processor';
import { FakeConverter, ReportConverter } from './report-converter';
import { WorkerModule } from './worker.module';

const DEFAULT_POLL_SECONDS = 10;
/** Rollup Bot is interactive: its queue is looked at more often. */
const DEFAULT_CHAT_POLL_SECONDS = 2;

function pollMs(name: string, fallback: number): number {
  const seconds = Number(process.env[name]);
  return (Number.isFinite(seconds) && seconds > 0 ? seconds : fallback) * 1000;
}

/**
 * Analysis service: two independent loops in one process, the AI pre-review (WORKER_POLL_SECONDS)
 * and Rollup Bot (CHAT_POLL_SECONDS), so a question never waits behind a long review. Each loop
 * processes its queue until it is empty, then waits; each pass also fails stale requests (timeout).
 * SIGTERM/SIGINT end both loops after the work in progress. In production (NODE_ENV=production)
 * it refuses to start with the fake AI client or the fake converter.
 */
async function bootstrap() {
  const logger = new Logger('Worker');
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    logger: ['error', 'warn', 'log'],
  });
  const reviews = app.get(AiReviewProcessor);
  const chat = app.get(ChatProcessor);

  let stopping = false;
  const wakers = new Set<() => void>();
  const stop = (signal: string) => {
    if (stopping) return;
    logger.log(`${signal}: stopping after the work in progress`);
    stopping = true;
    for (const wake of wakers) wake();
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

  /** Runs `step` until it reports `idle`, then waits `interval`; until stopped. */
  const loop = async (name: string, step: () => Promise<string>, interval: number) => {
    while (!stopping) {
      let outcome = 'idle';
      try {
        outcome = await step();
      } catch (err) {
        // Database or similar: logged without details (no document content), retried next poll.
        logger.error(`${name} pass failed: ${err instanceof Error ? err.name : 'unknown error'}`);
      }
      if (outcome !== 'idle' || stopping) continue;
      await new Promise<void>((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          wakers.delete(wake);
          resolve();
        };
        const timer = setTimeout(wake, interval);
        wakers.add(wake);
      });
    }
  };

  const reviewInterval = pollMs('WORKER_POLL_SECONDS', DEFAULT_POLL_SECONDS);
  const chatInterval = pollMs('CHAT_POLL_SECONDS', DEFAULT_CHAT_POLL_SECONDS);
  logger.log(
    `analysis service started (reviews every ${reviewInterval / 1000}s, chat every ${chatInterval / 1000}s)`,
  );
  await Promise.all([
    loop('queue', () => reviews.processNext(), reviewInterval),
    loop('chat queue', () => chat.processNext(), chatInterval),
  ]);

  await app.close();
  logger.log('analysis service stopped');
}

bootstrap().catch((err: unknown) => {
  new Logger('Worker').error(
    `failed to start: ${err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error'}`,
  );
  process.exit(1);
});
