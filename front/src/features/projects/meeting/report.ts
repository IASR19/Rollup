import { NEXT_STEP_LABEL, NEXT_STEPS, type NextStep } from '@/features/pmo/types';
import { addDays, daysBetween, formatMonth, mondayOf, plural, weekKey, weekLabel } from '@/lib/format';

import type { ActivityState, PipelineItem } from '../types';

/** What GET /projects/:id/meeting-report returns: plain facts, no executor names. */
export interface MeetingSite {
  id: string;
  siteCode: string;
  clientCode: string;
  name: string | null;
  uf: string;
  city: string | null;
  targetId: string | null;
  pmoStage: string | null;
  pmoNextStep: NextStep | null;
}

export interface MeetingActivity {
  siteId: string;
  stepId: string;
  state: ActivityState;
  hasExecutor: boolean;
  overdue: boolean;
  due: string | null;
  forecast: string | null;
  deliveredAt: string | null;
  sentAt: string | null;
  clientApprovedAt: string | null;
}

export interface MeetingData {
  today: string;
  sites: MeetingSite[];
  activities: MeetingActivity[];
}

/** Where a document stands, in the words used in a meeting. "Não se aplica" is left out. */
export type Phase = 'WAITING' | 'ON_HOLD' | 'TODO' | 'EXECUTING' | 'PENDING' | 'REVIEW' | 'TO_SEND' | 'CLIENT' | 'DONE';

export const PHASES: Phase[] = ['WAITING', 'ON_HOLD', 'TODO', 'EXECUTING', 'PENDING', 'REVIEW', 'TO_SEND', 'CLIENT', 'DONE'];

export const PHASE_LABEL: Record<Phase, string> = {
  WAITING: 'Aguardando liberação',
  ON_HOLD: 'On hold',
  TODO: 'A fazer',
  EXECUTING: 'Em execução',
  PENDING: 'Em pendência',
  REVIEW: 'Em revisão interna',
  TO_SEND: 'Aprovado, a enviar',
  CLIENT: 'Com o cliente',
  DONE: 'Concluído',
};

/** Released to us and not yet sent to the client: the work that depends on our team (set aside = On hold, or stopped by a pendency: out). */
export const OUR_HANDS: Phase[] = ['TODO', 'EXECUTING', 'REVIEW', 'TO_SEND'];

const PHASE_OF: Record<ActivityState, Phase | null> = {
  BLOCKED: 'WAITING',
  ON_HOLD: 'ON_HOLD',
  TODO: 'TODO',
  IN_PROGRESS: 'EXECUTING',
  PENDING: 'PENDING',
  DELIVERED: 'REVIEW',
  IN_REVIEW: 'REVIEW',
  APPROVED: 'TO_SEND',
  SENT_TO_CLIENT: 'CLIENT',
  CLIENT_APPROVED: 'DONE',
  PRE_COMPLETED: 'DONE',
  NOT_APPLICABLE: null,
};

export const phaseOf = (state: ActivityState) => PHASE_OF[state];

/** Who is on it, without naming anyone. */
export function progressLabel(a: Pick<MeetingActivity, 'state' | 'hasExecutor'>): string {
  switch (a.state) {
    case 'BLOCKED':
      return 'Aguardando a etapa anterior';
    case 'ON_HOLD':
      return 'On hold, não é para fazer agora';
    case 'TODO':
      return a.hasExecutor ? 'Atribuída, não iniciada' : 'Sem executor';
    case 'IN_PROGRESS':
      return 'Em execução';
    case 'PENDING':
      return 'Parada por uma pendência';
    case 'DELIVERED':
    case 'IN_REVIEW':
      return 'Em revisão interna';
    case 'APPROVED':
      return 'Aprovado, a enviar ao cliente';
    case 'SENT_TO_CLIENT':
      return 'Aguardando o cliente';
    case 'CLIENT_APPROVED':
      return 'Aprovado pelo cliente';
    case 'PRE_COMPLETED':
      return 'Já concluída';
    default:
      return 'Não se aplica';
  }
}

/**
 * The deadline still runs until the internal approval: "Aprovado, a enviar" met it (the API never
 * counts it as overdue), so it stays in our hands but out of the deadline numbers.
 */
export const hasRunningDeadline = (phase: Phase) => phase === 'TODO' || phase === 'EXECUTING' || phase === 'REVIEW';
export const DEADLINE_MET = 'Prazo cumprido, falta enviar';

/** "Faltam 3 dias", "Vence hoje", "2 dias de atraso" or "Sem prazo". */
export function deadlineText(due: string | null, today: string): string {
  if (!due) return 'Sem prazo';
  const days = daysBetween(today, due);
  if (days < 0) return plural(-days, 'dia de atraso', 'dias de atraso');
  if (days === 0) return 'Vence hoje';
  return `Faltam ${plural(days, 'dia', 'dias')}`;
}

export interface MeetingFilters {
  /** '' = every goal, 'none' = sites without a goal, otherwise a target id. */
  targetId: string;
  /** '' = every document of the pipeline. */
  stepId: string;
}

type Counts = Record<Phase, number>;
const emptyCounts = (): Counts => ({ WAITING: 0, ON_HOLD: 0, TODO: 0, EXECUTING: 0, PENDING: 0, REVIEW: 0, TO_SEND: 0, CLIENT: 0, DONE: 0 });

export interface StepRow {
  id: string;
  name: string;
  total: number;
  counts: Counts;
  overdue: number;
  /** Share closed with the client (0–1). */
  doneShare: number;
}

export interface WeekBar {
  key: string;
  label: string;
  monday: string;
  delivered: number;
  clientApproved: number;
}

export interface DueBucket {
  key: string;
  label: string;
  /** Monday of the week, for the week buckets. */
  monday: string | null;
  count: number;
  kind: 'late' | 'week' | 'later' | 'none';
}

export interface HandsRow {
  siteCode: string;
  clientCode: string;
  siteName: string;
  place: string;
  goal: string;
  step: string;
  phase: string;
  progress: string;
  due: string | null;
  dueWeek: string;
  deadline: string;
  overdue: boolean;
  forecast: string | null;
  forecastWeek: string;
}

export interface SiteRow {
  siteCode: string;
  clientCode: string;
  siteName: string;
  place: string;
  goal: string;
  steps: { state: string; due: string | null; dueWeek: string; deadline: string }[];
  pmoStage: string;
  pmoNextStep: string;
}

export interface MeetingReport {
  today: string;
  week: string;
  siteCount: number;
  total: number;
  counts: Counts;
  ourHands: number;
  withoutExecutor: number;
  overdue: number;
  dueThisWeek: number;
  doneShare: number;
  steps: StepRow[];
  weeks: WeekBar[];
  due: DueBucket[];
  hands: HandsRow[];
  pmo: { label: string; count: number }[];
  sites: SiteRow[];
  stepNames: string[];
}

export const WEEKS_BACK = 8;
export const WEEKS_AHEAD = 6;
export const NO_PMO = 'Sem vínculo com o Painel PMO';

const placeOf = (s: MeetingSite) => (s.city ? `${s.city}/${s.uf}` : s.uf);

export function buildReport(data: MeetingData, pipeline: PipelineItem[], targets: { id: string; month: string }[], filters: MeetingFilters): MeetingReport {
  const { today } = data;
  const goalOf = new Map(targets.map((t) => [t.id, formatMonth(t.month)]));
  const goal = (s: MeetingSite) => (s.targetId ? (goalOf.get(s.targetId) ?? '—') : 'Sem meta');
  const steps = pipeline.filter((p) => !filters.stepId || p.id === filters.stepId);
  const stepIds = new Set(steps.map((s) => s.id));
  const sites = data.sites.filter((s) => !filters.targetId || (filters.targetId === 'none' ? !s.targetId : s.targetId === filters.targetId));
  const siteById = new Map(sites.map((s) => [s.id, s]));
  const activities = data.activities.filter((a) => siteById.has(a.siteId) && stepIds.has(a.stepId));

  const counts = emptyCounts();
  const perStep = new Map(steps.map((s) => [s.id, { counts: emptyCounts(), overdue: 0 }]));
  const thisMonday = mondayOf(today);
  const weekEnd = addDays(thisMonday, 6);
  let overdue = 0;
  let withoutExecutor = 0;
  let dueThisWeek = 0;

  const weeks: WeekBar[] = Array.from({ length: WEEKS_BACK }, (_, i) => {
    const monday = addDays(thisMonday, (i - WEEKS_BACK + 1) * 7);
    return { key: weekKey(monday), label: weekLabel(monday), monday, delivered: 0, clientApproved: 0 };
  });
  const weekIndex = new Map(weeks.map((w, i) => [w.key, i]));

  const due: DueBucket[] = [
    { key: 'late', label: 'Atrasados', monday: null, count: 0, kind: 'late' },
    ...Array.from({ length: WEEKS_AHEAD }, (_, i): DueBucket => {
      const monday = addDays(thisMonday, i * 7);
      return { key: weekKey(monday), label: weekLabel(monday), monday, count: 0, kind: 'week' };
    }),
    { key: 'later', label: 'Depois', monday: null, count: 0, kind: 'later' },
    { key: 'none', label: 'Sem prazo', monday: null, count: 0, kind: 'none' },
  ];
  const lastMonday = addDays(thisMonday, (WEEKS_AHEAD - 1) * 7);

  const stepName = new Map(steps.map((s) => [s.id, s.name]));
  const hands: (HandsRow & { sortDue: string })[] = [];

  for (const a of activities) {
    const phase = phaseOf(a.state);
    if (!phase) continue;
    counts[phase]++;
    const step = perStep.get(a.stepId)!;
    step.counts[phase]++;
    if (a.overdue) {
      overdue++;
      step.overdue++;
    }
    const w1 = a.deliveredAt ? weekIndex.get(weekKey(a.deliveredAt)) : undefined;
    if (w1 !== undefined) weeks[w1].delivered++;
    const w2 = a.clientApprovedAt ? weekIndex.get(weekKey(a.clientApprovedAt)) : undefined;
    if (w2 !== undefined) weeks[w2].clientApproved++;

    if (!OUR_HANDS.includes(phase)) continue;
    if (a.state === 'TODO' && !a.hasExecutor) withoutExecutor++;
    const running = hasRunningDeadline(phase);
    if (running) {
      if (a.due && !a.overdue && a.due <= weekEnd) dueThisWeek++;
      const bucket = !a.due
        ? due[due.length - 1]
        : a.overdue
          ? due[0]
          : a.due > addDays(lastMonday, 6)
            ? due[due.length - 2]
            : (due.find((b) => b.monday === mondayOf(a.due!)) ?? due[1]);
      bucket.count++;
    }

    const site = siteById.get(a.siteId)!;
    hands.push({
      siteCode: site.siteCode,
      clientCode: site.clientCode,
      siteName: site.name ?? '',
      place: placeOf(site),
      goal: goal(site),
      step: stepName.get(a.stepId) ?? '',
      phase: PHASE_LABEL[phase],
      progress: progressLabel(a),
      due: a.due,
      dueWeek: weekLabel(a.due),
      deadline: running ? deadlineText(a.due, today) : DEADLINE_MET,
      overdue: a.overdue,
      forecast: a.forecast,
      forecastWeek: weekLabel(a.forecast),
      sortDue: running ? (a.due ?? '9999-12-31') : '9999-12-30',
    });
  }
  // Most urgent first: overdue (longest late first), then the nearest due date; deadline met or no date at the end.
  hands.sort((x, y) => Number(y.overdue) - Number(x.overdue) || x.sortDue.localeCompare(y.sortDue) || x.siteCode.localeCompare(y.siteCode));

  const total = PHASES.reduce((s, p) => s + counts[p], 0);
  const byActivity = new Map<string, MeetingActivity>();
  for (const a of activities) byActivity.set(`${a.siteId}|${a.stepId}`, a);

  const pmoCounts = new Map<string, number>();
  for (const s of sites) {
    const label = s.pmoNextStep ? NEXT_STEP_LABEL[s.pmoNextStep] : NO_PMO;
    pmoCounts.set(label, (pmoCounts.get(label) ?? 0) + 1);
  }
  const pmo = [...NEXT_STEPS.map((k) => NEXT_STEP_LABEL[k]), NO_PMO].map((label) => ({ label, count: pmoCounts.get(label) ?? 0 })).filter((p) => p.count > 0);

  return {
    today,
    week: weekLabel(today),
    siteCount: sites.length,
    total,
    counts,
    ourHands: OUR_HANDS.reduce((s, p) => s + counts[p], 0),
    withoutExecutor,
    overdue,
    dueThisWeek,
    doneShare: total ? counts.DONE / total : 0,
    steps: steps.map((s) => {
      const c = perStep.get(s.id)!;
      const t = PHASES.reduce((sum, p) => sum + c.counts[p], 0);
      return { id: s.id, name: s.name, total: t, counts: c.counts, overdue: c.overdue, doneShare: t ? c.counts.DONE / t : 0 };
    }),
    weeks,
    due,
    hands: hands.map(({ sortDue: _, ...row }) => row),
    pmo: pmo.length === 1 && pmo[0].label === NO_PMO ? [] : pmo,
    stepNames: steps.map((s) => s.name),
    sites: sites.map((s) => ({
      siteCode: s.siteCode,
      clientCode: s.clientCode,
      siteName: s.name ?? '',
      place: placeOf(s),
      goal: goal(s),
      steps: steps.map((p) => {
        const a = byActivity.get(`${s.id}|${p.id}`);
        if (!a) return { state: '—', due: null, dueWeek: '—', deadline: '' };
        const phase = phaseOf(a.state);
        return {
          state: progressLabel(a),
          due: a.due,
          dueWeek: weekLabel(a.due),
          deadline: phase && hasRunningDeadline(phase) ? deadlineText(a.due, today) : phase === 'TO_SEND' ? DEADLINE_MET : '',
        };
      }),
      pmoStage: s.pmoStage ?? '—',
      pmoNextStep: s.pmoNextStep ? NEXT_STEP_LABEL[s.pmoNextStep] : '—',
    })),
  };
}

/** "34%" */
export const percent = (share: number) => `${Math.round(share * 100)}%`;
