import 'reflect-metadata';

import type { VercelRequest, VercelResponse } from '@vercel/node';

import { createApp } from '../src/bootstrap';

type ExpressHandler = (req: VercelRequest, res: VercelResponse) => void;

/** With `builds` in vercel.json the `functions` key is unavailable, so the limit lives here. */
export const config = { maxDuration: 30 };

/**
 * Caches the Nest app (and its TypeORM pool) across warm invocations of the same function
 * instance; it is only recreated on cold start. No background work runs here: periodic jobs are
 * driven by Vercel Cron (see the cron controller).
 */
let cachedHandler: Promise<ExpressHandler> | null = null;

async function bootstrapHandler(): Promise<ExpressHandler> {
  const app = await createApp();
  await app.init();
  return app.getHttpAdapter().getInstance();
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!cachedHandler) {
    cachedHandler = bootstrapHandler().catch((error) => {
      cachedHandler = null;
      throw error;
    });
  }
  const expressApp = await cachedHandler;
  expressApp(req, res);
}
