import type { NextStep } from '@/features/pmo/types';

/** Columns of the PMO sheet the Visão geral can group the PMTS by. */
export type OverviewGroupBy = 'megaProject' | 'macroObjective' | 'program' | 'pmtsType' | 'reference';

export const GROUP_BY_OPTIONS: { value: OverviewGroupBy; label: string }[] = [
  { value: 'megaProject', label: 'Mega projeto' },
  { value: 'macroObjective', label: 'Objetivo macro' },
  { value: 'program', label: 'Programa' },
  { value: 'pmtsType', label: 'Tipo de PMTS' },
  { value: 'reference', label: 'Onda' },
];

export type StepCounts = Record<NextStep | 'none', number>;

/** PMTS waiting for our Pré-Solução in one goal month: executive project in hand or to ask for. */
export interface SolutionMonth {
  month: string | null;
  has: number;
  ask: number;
}

export interface SheetGroup {
  key: string | null;
  label: string | null;
  total: number;
  steps: StepCounts;
  solution: { has: number; ask: number };
  inRollup: number;
  solutionByMonth: SolutionMonth[];
}

export interface SheetOverview {
  by: OverviewGroupBy;
  importedAt: string | null;
  totals: Omit<SheetGroup, 'key' | 'label' | 'solutionByMonth'>;
  solutionByMonth: SolutionMonth[];
  groups: SheetGroup[];
}

export interface ProjectOverview {
  id: string;
  name: string;
  clientName: string;
  siteCount: number;
  stages: { key: string; label: string; total: number }[];
  tasks: { open: number; overdue: number; review: number; unassigned: number };
  pmo: { linked: number; solution: { has: number; ask: number }; withClient: number };
  nextTarget: { month: string; sites: number; sent: number } | null;
}

export interface ProjectsOverview {
  today: string;
  items: ProjectOverview[];
}
