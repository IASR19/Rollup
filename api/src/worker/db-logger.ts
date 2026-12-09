import { Logger as NestLogger } from '@nestjs/common';
import type { Logger as TypeOrmLogger } from 'typeorm';

/** SQLSTATE of a driver error, when there is one. */
function sqlState(error: string | Error): string {
  return typeof error === 'object' && error && 'code' in error ? String(error.code) : 'unknown';
}

/** The start of the SQL text, on one line (placeholders only: the values are never part of it). */
function head(query: string): string {
  const line = query.replace(/\s+/g, ' ').trim();
  return line.length > 120 ? `${line.slice(0, 120)}…` : line;
}

/**
 * TypeORM logger of the analysis service. Nothing of a document may reach the logs (spec §7), and
 * the worker writes summaries and findings as query parameters: a failed query is logged with its
 * SQLSTATE and the start of its SQL text only — never the parameters nor the driver message (which
 * can quote a value). Queries, slow queries, schema and migration messages are not logged.
 */
export class WorkerDbLogger implements TypeOrmLogger {
  private readonly logger = new NestLogger('Database');

  logQuery(): void {}

  logQueryError(error: string | Error, query: string): void {
    this.logger.error(`query failed (SQLSTATE ${sqlState(error)}): ${head(query)}`);
  }

  logQuerySlow(): void {}

  logSchemaBuild(): void {}

  logMigration(): void {}

  log(level: 'log' | 'info' | 'warn', message: unknown): void {
    if (level === 'warn') this.logger.warn(typeof message === 'string' ? message : 'warning');
  }
}
