import { describe, expect, it } from 'vitest';

import type { PipelineItem } from '../types';
import { buildReport, deadlineText, type MeetingActivity, type MeetingData, type MeetingSite, progressLabel } from './report';

const step = (id: string, name: string, position: number): PipelineItem => ({ id, deliverableTypeId: `dt-${id}`, code: id, name, position, slaBusinessDays: 5, aiReviewCapable: false });
const pipeline = [step('s1', 'Pré-Solução', 1), step('s2', 'PPI', 2)];
const targets = [{ id: 't1', month: '2027-01' }];

const site = (id: string, extra: Partial<MeetingSite> = {}): MeetingSite => ({
  id,
  siteCode: id.toUpperCase(),
  clientCode: `P-${id}`,
  name: `Site ${id}`,
  uf: 'CE',
  city: 'Fortaleza',
  targetId: 't1',
  pmoStage: null,
  pmoNextStep: null,
  ...extra,
});
const act = (siteId: string, stepId: string, state: MeetingActivity['state'], extra: Partial<MeetingActivity> = {}): MeetingActivity => ({
  siteId,
  stepId,
  state,
  hasExecutor: false,
  overdue: false,
  due: null,
  forecast: null,
  deliveredAt: null,
  sentAt: null,
  clientApprovedAt: null,
  ...extra,
});

// Monday, W50.
const today = '2026-12-07';
const data: MeetingData = {
  today,
  sites: [site('a', { pmoNextStep: 'SOLUTION' }), site('b'), site('c', { targetId: null })],
  activities: [
    act('a', 's1', 'IN_PROGRESS', { hasExecutor: true, due: '2026-12-09', deliveredAt: null }),
    act('a', 's2', 'BLOCKED'),
    act('b', 's1', 'TODO', { overdue: true, due: '2026-12-01' }),
    act('b', 's2', 'NOT_APPLICABLE'),
    act('c', 's1', 'CLIENT_APPROVED', { deliveredAt: '2026-11-25', clientApprovedAt: '2026-12-02' }),
    act('c', 's2', 'APPROVED', { due: '2027-03-01', deliveredAt: '2026-12-07' }),
  ],
};

describe('meeting report', () => {
  it('counts documents by phase, leaving "Não se aplica" out', () => {
    const r = buildReport(data, pipeline, targets, { targetId: '', stepId: '' });
    expect(r.week).toBe('W50');
    expect(r.siteCount).toBe(3);
    expect(r.total).toBe(5);
    expect(r.counts).toMatchObject({ WAITING: 1, TODO: 1, EXECUTING: 1, TO_SEND: 1, DONE: 1, CLIENT: 0 });
    expect(r.ourHands).toBe(3);
    expect(r.withoutExecutor).toBe(1);
    expect(r.overdue).toBe(1);
    expect(r.dueThisWeek).toBe(1);
    expect(r.doneShare).toBeCloseTo(0.2);
    expect(r.steps.map((s) => [s.name, s.total, s.overdue])).toEqual([
      ['Pré-Solução', 3, 1],
      ['PPI', 2, 0],
    ]);
  });

  it('groups deliveries by ISO week and deadlines by due week', () => {
    const r = buildReport(data, pipeline, targets, { targetId: '', stepId: '' });
    expect(r.weeks).toHaveLength(8);
    expect(r.weeks.at(-1)).toMatchObject({ label: 'W50', delivered: 1, clientApproved: 0 });
    expect(r.weeks.at(-2)).toMatchObject({ label: 'W49', delivered: 0, clientApproved: 1 });
    expect(r.weeks.at(-3)).toMatchObject({ label: 'W48', delivered: 1 });
    expect(r.due.map((d) => [d.label, d.count])).toEqual([
      ['Atrasados', 1],
      ['W50', 1],
      ['W51', 0],
      ['W52', 0],
      ['W53', 0],
      ['W01', 0],
      ['W02', 0],
      ['Depois', 0],
      ['Sem prazo', 0],
    ]);
  });

  it('lists the work in our hands, most urgent first, without naming anyone', () => {
    const r = buildReport(data, pipeline, targets, { targetId: '', stepId: '' });
    expect(r.hands.map((h) => [h.siteCode, h.step, h.progress, h.deadline, h.dueWeek])).toEqual([
      ['B', 'Pré-Solução', 'Sem executor', '6 dias de atraso', 'W49'],
      ['A', 'Pré-Solução', 'Em execução', 'Faltam 2 dias', 'W50'],
      ['C', 'PPI', 'Aprovado, a enviar ao cliente', 'Prazo cumprido, falta enviar', 'W09'],
    ]);
    expect(r.hands[0].goal).toBe('jan/2027');
    expect(r.hands[2].goal).toBe('Sem meta');
  });

  it('"aprovado, a enviar" already met the deadline: in our hands, out of the deadline numbers', () => {
    const late = { ...data, activities: [act('a', 's1', 'APPROVED', { due: '2026-11-30' })] };
    const r = buildReport(late, pipeline, targets, { targetId: '', stepId: '' });
    expect(r.ourHands).toBe(1);
    expect(r.dueThisWeek).toBe(0);
    expect(r.due.reduce((s, d) => s + d.count, 0)).toBe(0);
    expect(r.hands[0].deadline).toBe('Prazo cumprido, falta enviar');
    expect(r.sites[0].steps[0].deadline).toBe('Prazo cumprido, falta enviar');
  });

  it('filters by goal and by document', () => {
    const noGoal = buildReport(data, pipeline, targets, { targetId: 'none', stepId: '' });
    expect(noGoal.siteCount).toBe(1);
    expect(noGoal.total).toBe(2);
    const onlyPpi = buildReport(data, pipeline, targets, { targetId: 't1', stepId: 's2' });
    expect(onlyPpi.stepNames).toEqual(['PPI']);
    expect(onlyPpi.total).toBe(1);
    expect(onlyPpi.sites[0].steps).toEqual([{ state: 'Aguardando a etapa anterior', due: null, dueWeek: '—', deadline: '' }]);
  });

  it('shows the PMO "o que falta" only when some site is linked to the panel', () => {
    const r = buildReport(data, pipeline, targets, { targetId: '', stepId: '' });
    expect(r.pmo).toEqual([
      { label: 'Fazer Pré-Solução', count: 1 },
      { label: 'Sem vínculo com o Painel PMO', count: 2 },
    ]);
    expect(buildReport(data, pipeline, targets, { targetId: '', stepId: '' }).sites[0].pmoNextStep).toBe('Fazer Pré-Solução');
    const unlinked = buildReport({ ...data, sites: data.sites.map((s) => ({ ...s, pmoNextStep: null })) }, pipeline, targets, { targetId: '', stepId: '' });
    expect(unlinked.pmo).toEqual([]);
  });

  it('describes the deadline and the progress in plain words', () => {
    expect(deadlineText(null, today)).toBe('Sem prazo');
    expect(deadlineText(today, today)).toBe('Vence hoje');
    expect(deadlineText('2026-12-08', today)).toBe('Faltam 1 dia');
    expect(deadlineText('2026-12-06', today)).toBe('1 dia de atraso');
    expect(progressLabel({ state: 'TODO', hasExecutor: true })).toBe('Atribuída, não iniciada');
    expect(progressLabel({ state: 'IN_REVIEW', hasExecutor: true })).toBe('Em revisão interna');
  });
});
