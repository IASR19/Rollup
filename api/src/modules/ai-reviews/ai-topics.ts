import { EntityManager } from 'typeorm';

import { normalizeTopicName } from '../ai-admin/ai-admin.rules';

/** Topics most used in findings of the last 12 months (by the finding's `created_at`), ties by name. */
export async function topTopicNames(manager: EntityManager, limit = 200): Promise<string[]> {
  const rows: { name: string }[] = await manager.query(
    `SELECT t.name
       FROM ai_review_findings f
       JOIN ai_finding_topics t ON t.id = f.topic_id
      WHERE f.created_at >= now() - interval '12 months'
      GROUP BY t.id, t.name
      ORDER BY count(*) DESC, t.name ASC
      LIMIT $1`,
    [limit],
  );
  return rows.map((r) => r.name);
}

/**
 * Finds or creates the topics of `names`; the key of the map is `normalizeTopicName(name)`. The
 * stored name is the first one that arrived.
 */
export async function resolveTopicIds(
  manager: EntityManager,
  names: string[],
): Promise<Map<string, string>> {
  const byKey = new Map<string, string>();
  for (const name of names) {
    const key = normalizeTopicName(name);
    if (key && !byKey.has(key)) byKey.set(key, name);
  }
  const ids = new Map<string, string>();
  if (!byKey.size) return ids;
  // One fixed order for every worker: two workers inserting the same new topics in opposite orders
  // would each wait on the other's unique-index entry (deadlock, and a review already paid for fails).
  const keys = [...byKey.keys()].sort();
  await manager.query(
    `INSERT INTO ai_finding_topics (name, normalized_name)
     SELECT n, k FROM unnest($1::text[], $2::text[]) AS u(n, k)
      ORDER BY k
     ON CONFLICT (normalized_name) DO NOTHING`,
    [keys.map((k) => byKey.get(k)), keys],
  );
  const rows: { id: string; normalized_name: string }[] = await manager.query(
    `SELECT id, normalized_name FROM ai_finding_topics WHERE normalized_name = ANY($1::text[])`,
    [keys],
  );
  for (const r of rows) ids.set(r.normalized_name, r.id);
  return ids;
}
