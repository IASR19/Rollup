import { NEXT_STEPS, type NextStep } from './pmo.rules';

/**
 * Columns of the sheet the overview can group the PMTS by. "Mega projeto" is what the sheet calls
 * the project; the others are other ways the PMO slices the same rollout.
 */
export const OVERVIEW_GROUPS = {
  megaProject: `p.scope->>'megaProject'`,
  macroObjective: `p.scope->>'macroObjective'`,
  program: `p.scope->>'program'`,
  pmtsType: `p.scope->>'pmtsType'`,
  reference: 'p.reference',
} as const;
export type OverviewGroup = keyof typeof OVERVIEW_GROUPS;

/** One count of the overview query: PMTS with the same group, step, mark, goal month and link. */
export interface OverviewRow {
  key: string | null;
  nextStep: string | null;
  executiveProject: boolean;
  metaMonth: string | null;
  inRollup: boolean;
  n: number;
}

type StepCounts = Record<NextStep | 'none', number>;

/** PMTS waiting for our Pré-Solução in one goal month: executive project in hand or to ask for. */
export interface SolutionMonth {
  month: string | null;
  has: number;
  ask: number;
}

export interface OverviewGroupView {
  key: string | null;
  label: string | null;
  total: number;
  steps: StepCounts;
  solution: { has: number; ask: number };
  /** PMTS already brought into a project of Rollup. */
  inRollup: number;
  solutionByMonth: SolutionMonth[];
}

const emptySteps = (): StepCounts =>
  Object.fromEntries([...NEXT_STEPS, 'none'].map((s) => [s, 0])) as StepCounts;

/** Same name with other accents, case or spaces ("CONCESSÃO" and "CONCESSAO") is one group. */
export function groupKey(value: string | null): string | null {
  const v = value
    ?.normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return v || null;
}

function addMonth(list: Map<string, SolutionMonth>, row: OverviewRow) {
  const key = row.metaMonth ?? '';
  const month = list.get(key) ?? { month: row.metaMonth, has: 0, ask: 0 };
  if (row.executiveProject) month.has += row.n;
  else month.ask += row.n;
  list.set(key, month);
}

/** Goal months in order, the PMTS without a goal last. */
const monthsOf = (list: Map<string, SolutionMonth>) =>
  [...list.values()].sort((a, b) =>
    a.month === b.month
      ? 0
      : a.month === null
        ? 1
        : b.month === null
          ? -1
          : a.month < b.month
            ? -1
            : 1,
  );

/**
 * The overview of the sheet: totals and one line per group, the groups with the most PMTS waiting
 * for our Pré-Solução first. A group's label is the spelling most of its PMTS use.
 */
export function overviewOf(rows: OverviewRow[]) {
  const totals = { total: 0, steps: emptySteps(), solution: { has: 0, ask: 0 }, inRollup: 0 };
  const months = new Map<string, SolutionMonth>();
  const groups = new Map<
    string,
    Omit<OverviewGroupView, 'label' | 'solutionByMonth'> & {
      spellings: Map<string, number>;
      months: Map<string, SolutionMonth>;
    }
  >();
  for (const row of rows) {
    const key = groupKey(row.key);
    let g = groups.get(key ?? '');
    if (!g) {
      g = {
        key,
        total: 0,
        steps: emptySteps(),
        solution: { has: 0, ask: 0 },
        inRollup: 0,
        spellings: new Map(),
        months: new Map(),
      };
      groups.set(key ?? '', g);
    }
    const step = (NEXT_STEPS as readonly string[]).includes(row.nextStep ?? '')
      ? (row.nextStep as NextStep)
      : 'none';
    for (const target of [totals, g]) {
      target.total += row.n;
      target.steps[step] += row.n;
      if (row.inRollup) target.inRollup += row.n;
      if (step === 'SOLUTION') {
        if (row.executiveProject) target.solution.has += row.n;
        else target.solution.ask += row.n;
      }
    }
    if (row.key) g.spellings.set(row.key, (g.spellings.get(row.key) ?? 0) + row.n);
    if (step === 'SOLUTION') {
      addMonth(months, row);
      addMonth(g.months, row);
    }
  }
  const solution = (g: { solution: { has: number; ask: number } }) =>
    g.solution.has + g.solution.ask;
  return {
    totals,
    solutionByMonth: monthsOf(months),
    groups: [...groups.values()]
      .map(({ spellings, months: own, ...g }) => ({
        ...g,
        label:
          [...spellings.entries()].sort(
            (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
          )[0]?.[0] ?? null,
        solutionByMonth: monthsOf(own),
      }))
      .sort(
        (a, b) =>
          Number(a.key === null) - Number(b.key === null) ||
          solution(b) - solution(a) ||
          b.total - a.total ||
          (a.label ?? '').localeCompare(b.label ?? ''),
      ),
  };
}
