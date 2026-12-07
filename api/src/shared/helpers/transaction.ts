import { DataSource, EntityManager, QueryFailedError } from 'typeorm';

import { PG_DEADLOCK_DETECTED, PG_SERIALIZATION_FAILURE } from '../../common/constants/error-codes';

/**
 * Runs `work` in a READ COMMITTED transaction, retrying on deadlock / serialization failures.
 * Concurrency safety comes from row locks (SELECT ... FOR UPDATE) and conditional updates
 * inside each service, plus database constraints as the last line of defense.
 */
export async function withTransaction<T>(
  dataSource: DataSource,
  work: (manager: EntityManager) => Promise<T>,
  retries = 3,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await dataSource.transaction('READ COMMITTED', work);
    } catch (error) {
      const code = error instanceof QueryFailedError ? (error as any).driverError?.code : undefined;
      const retryable = code === PG_DEADLOCK_DETECTED || code === PG_SERIALIZATION_FAILURE;
      if (!retryable || attempt >= retries) throw error;
    }
  }
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = (error as any).driverError;
  return driverError?.code === '23505' && (!constraint || driverError?.constraint === constraint);
}
