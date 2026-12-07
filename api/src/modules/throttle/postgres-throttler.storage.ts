import { Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/**
 * Rate-limit storage in Postgres. The default in-memory storage is per process: on Vercel every
 * function instance starts with empty counters, so parallel requests would bypass the limits.
 * One atomic upsert per request keeps a fixed window per key shared by all instances.
 */
@Injectable()
export class PostgresThrottlerStorage implements ThrottlerStorage {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async increment(key: string, ttl: number, limit: number): Promise<ThrottlerStorageRecord> {
    const rows: { hits: number; ttl_s: string }[] = await this.dataSource.query(
      `INSERT INTO throttle_counters (key, hits, expires_at)
       VALUES ($1, 1, now() + make_interval(secs => $2::double precision / 1000))
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN throttle_counters.expires_at <= now() THEN 1 ELSE throttle_counters.hits + 1 END,
         expires_at = CASE WHEN throttle_counters.expires_at <= now() THEN EXCLUDED.expires_at
                           ELSE throttle_counters.expires_at END
       RETURNING hits, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - now())))) AS ttl_s`,
      [key.slice(0, 200), ttl],
    );
    const totalHits = Number(rows[0].hits);
    const timeToExpire = Number(rows[0].ttl_s);
    const isBlocked = totalHits > limit;
    return { totalHits, timeToExpire, isBlocked, timeToBlockExpire: isBlocked ? timeToExpire : 0 };
  }

  /** Removes windows that ended long ago (called by the expiration cron). */
  async purgeExpired(): Promise<number> {
    const result = await this.dataSource.query(
      `DELETE FROM throttle_counters WHERE expires_at < now() - interval '1 hour'`,
    );
    return Array.isArray(result) ? Number(result[1] ?? 0) : 0;
  }
}
