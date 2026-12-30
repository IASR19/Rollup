import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ActivityCard } from '@/features/activities/types';
import type { CellValue } from '@/features/projects/sheet';
import { demoActivity } from '@/features/tour/demo';
import { api } from '@/shared/api/client';

import { ID_HEADER, loadAllCards, parseDay, readDates } from './dates';

const card = (id: string, plannedDate: string | null): ActivityCard => ({ ...demoActivity(), id, plannedDate });
const sheet = (...rows: CellValue[][]) => [{ name: 'Tarefas', matrix: [['Quadro · P'], [], ['Status (coluna do quadro)', 'Data plan', ID_HEADER], ...rows] }];

describe('parseDay', () => {
  it('takes the ways a date comes from Excel and refuses what is not one', () => {
    expect(parseDay('2027-03-10')).toBe('2027-03-10');
    expect(parseDay('10/3/2027')).toBe('2027-03-10');
    expect(parseDay('10/03/27')).toBe('2027-03-10');
    expect(parseDay(46456)).toBe('2027-03-10');
    for (const bad of ['31/02/2027', 'amanhã', '03/2027', 12]) expect(parseDay(bad)).toBeNull();
  });
});

describe('readDates', () => {
  const cards = [card('a', '2027-01-10'), card('b', null), card('c', '2027-01-10')];

  it('finds what changes; same date and empty cell keep the current one', () => {
    const res = readDates(sheet(['A fazer', '2027-02-01', 'a'], ['A fazer', '05/02/2027', 'b'], ['Entregue', null, 'c']), cards);
    expect(res.changes.map((c) => [c.card.id, c.to])).toEqual([
      ['a', '2027-02-01'],
      ['b', '2027-02-05'],
    ]);
    expect(res).toMatchObject({ unchanged: 1, errors: [] });
  });

  it('reports the line of each problem and still takes the good ones', () => {
    const res = readDates(sheet(['x', 'logo', 'a'], ['x', '2027-02-01', 'gone'], ['x', '2027-02-01', 'b'], ['x', '2027-02-02', 'b'], ['x', '2027-02-02', null]), cards);
    expect(res.changes.map((c) => c.card.id)).toEqual(['b']);
    expect(res.errors.map((e) => e.line)).toEqual([4, 5, 7, 8]);
  });

  it('refuses a sheet that is not the one of the board', () => {
    expect(() => readDates([{ name: 'x', matrix: [['Sigla', 'Data plan']] }], cards)).toThrow(/Exportar Excel/);
  });
});

describe('loadAllCards', () => {
  const get = vi.spyOn(api, 'get');
  beforeEach(() => {
    get.mockReset();
  });

  it('reads a project past the limit one document at a time', async () => {
    get.mockImplementation((_path, q) => {
      const step = (q as Record<string, string>).projectDeliverableId;
      return Promise.resolve({ items: [card(step ?? 'first', null)], truncated: !step, limit: 1 });
    });
    const res = await loadAllCards({ projectId: 'p' }, ['s1', 's2']);
    expect(res.items.map((c) => c.id)).toEqual(['s1', 's2']);
    expect(res.truncated).toBe(false);
  });
});
