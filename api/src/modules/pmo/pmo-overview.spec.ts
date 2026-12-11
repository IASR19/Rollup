import { groupKey, overviewOf, type OverviewRow } from './pmo-overview';

const row = (r: Partial<OverviewRow>): OverviewRow => ({
  key: 'CAPACIDADE',
  nextStep: 'SOLUTION',
  executiveProject: 'TO_CHECK',
  metaMonth: '2027-01',
  inRollup: false,
  n: 1,
  ...r,
});

describe('PMO overview', () => {
  it('folds accents, case and spaces into one group', () => {
    expect(groupKey('Concessão  - Acesso Móvel ')).toBe('CONCESSAO - ACESSO MOVEL');
    expect(groupKey('  ')).toBeNull();
    expect(groupKey(null)).toBeNull();
  });

  it('counts steps, the executive project and the PMTS in Rollup per group and in total', () => {
    const o = overviewOf([
      row({ n: 3 }),
      row({ executiveProject: 'HAVE', n: 2, inRollup: true }),
      row({ executiveProject: 'MISSING', n: 6 }),
      row({ nextStep: 'DONE', n: 4 }),
      row({ nextStep: null, n: 1 }),
      row({ key: 'REGULATORIO', nextStep: 'SURVEY', n: 5 }),
    ]);
    expect(o.totals.total).toBe(21);
    expect(o.totals.steps).toMatchObject({ SOLUTION: 11, DONE: 4, SURVEY: 5, none: 1, PPI: 0 });
    expect(o.totals.solution).toEqual({ TO_CHECK: 3, MISSING: 6, HAVE: 2 });
    expect(o.totals.inRollup).toBe(2);
    const [cap, reg] = o.groups;
    expect(cap).toMatchObject({
      label: 'CAPACIDADE',
      total: 16,
      solution: { TO_CHECK: 3, MISSING: 6, HAVE: 2 },
      inRollup: 2,
    });
    expect(reg).toMatchObject({
      label: 'REGULATORIO',
      total: 5,
      solution: { TO_CHECK: 0, MISSING: 0, HAVE: 0 },
    });
  });

  it('labels a group with the spelling most of its PMTS use', () => {
    const o = overviewOf([
      row({ key: 'CONCESSÃO - ACESSO MÓVEL', n: 5 }),
      row({ key: 'CONCESSÃO - ACESSO MOVEL', n: 2 }),
    ]);
    expect(o.groups).toHaveLength(1);
    expect(o.groups[0]).toMatchObject({ label: 'CONCESSÃO - ACESSO MÓVEL', total: 7 });
  });

  it('orders groups by PMTS waiting for our Pré-Solução, the blank group last', () => {
    const o = overviewOf([
      row({ key: null, n: 9 }),
      row({ key: 'A', nextStep: 'DONE', n: 20 }),
      row({ key: 'B', n: 1 }),
      row({ key: 'C', n: 4 }),
    ]);
    expect(o.groups.map((g) => g.label)).toEqual(['C', 'B', 'A', null]);
  });

  it('splits the Pré-Solução queue by goal month, without a goal last', () => {
    const o = overviewOf([
      row({ metaMonth: null, n: 1 }),
      row({ metaMonth: '2027-03', executiveProject: 'HAVE', n: 2 }),
      row({ metaMonth: '2027-03', executiveProject: 'MISSING', n: 5 }),
      row({ metaMonth: '2027-01', n: 3 }),
      row({ metaMonth: '2027-01', nextStep: 'DONE', n: 8 }),
    ]);
    expect(o.solutionByMonth).toEqual([
      { month: '2027-01', TO_CHECK: 3, MISSING: 0, HAVE: 0 },
      { month: '2027-03', TO_CHECK: 0, MISSING: 5, HAVE: 2 },
      { month: null, TO_CHECK: 1, MISSING: 0, HAVE: 0 },
    ]);
    expect(o.groups[0].solutionByMonth).toEqual(o.solutionByMonth);
  });
});
