import { EntityManager } from 'typeorm';

import { resolveTopicIds } from './ai-topics';

describe('resolveTopicIds', () => {
  it('inserts the new topics in one fixed order, whatever order the findings bring them', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const manager = {
      query: (sql: string, params: unknown[]) => {
        calls.push({ sql, params });
        return Promise.resolve([]);
      },
    } as unknown as EntityManager;

    await resolveTopicIds(manager, ['Tabela de cabos', 'Altura da antena', 'altura  da antena']);
    await resolveTopicIds(manager, ['Altura da antena', 'Tabela de cabos']);

    const inserts = calls.filter((c) => c.sql.startsWith('INSERT'));
    expect(inserts).toHaveLength(2);
    expect(inserts[0].params[1]).toEqual(inserts[1].params[1]);
    expect(inserts[0].params).toEqual([
      ['Altura da antena', 'Tabela de cabos'],
      ['altura da antena', 'tabela de cabos'],
    ]);
    expect(inserts[0].sql).toContain('ORDER BY k');
  });
});
