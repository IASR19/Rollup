import { EntityManager } from 'typeorm';

/**
 * Runs a statement with RETURNING and gives back the rows. The TypeORM postgres driver returns
 * `[rows, affectedCount]` for UPDATE/DELETE but plain rows for SELECT/INSERT; this hides that.
 */
export async function queryRows<T = Record<string, unknown>>(
  manager: EntityManager,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result: unknown = await manager.query(sql, params);
  if (
    Array.isArray(result) &&
    result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === 'number'
  )
    return result[0] as T[];
  return result as T[];
}
