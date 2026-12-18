import { describe, expect, it } from 'vitest';

import { STATE_LABEL, STATE_ORDER } from '@/features/projects/types';
import { demoActivity } from '@/features/tour/demo';

import { columnKeyOf, dropOn, isFilled, missingFor } from './drop';
import type { BoardColumnView, ColumnField } from './types';

const card = (over: Partial<ReturnType<typeof demoActivity>> = {}) => ({ ...demoActivity(), ...over });
const system = (key: (typeof STATE_ORDER)[number]): BoardColumnView => ({
  key,
  custom: false,
  title: STATE_LABEL[key],
  baseState: key,
  canPut: false,
  canTake: false,
  requires: [],
  fields: [],
});
const created = (over: Partial<BoardColumnView> = {}): BoardColumnView => ({ ...system('APPROVED'), key: 'c1', custom: true, title: 'Aguardar para envio', canPut: true, ...over });
const takes = (c: ReturnType<typeof card>, columns = STATE_ORDER.map(system)) => columns.filter((col) => dropOn(c, col)).map((col) => col.key);

describe('where a card is shown', () => {
  it('in its created column, or in the step when the board does not show that column', () => {
    const c = card({ state: 'APPROVED', column: { id: 'c1', title: 'Aguardar para envio' } });
    expect(columnKeyOf(c, new Set(['APPROVED', 'c1']))).toBe('c1');
    expect(columnKeyOf(c, new Set(['APPROVED']))).toBe('APPROVED');
    expect(columnKeyOf(card(), new Set(['TODO']))).toBe('TODO');
  });
});

describe('what a drop means', () => {
  it('created column of the same step: in, and back out to the step', () => {
    const c = card({ state: 'APPROVED', columnTargets: ['c1'], moves: ['SENT_TO_CLIENT'] });
    expect(dropOn(c, created())).toEqual({ kind: 'COLUMN', columnId: 'c1' });
    expect(dropOn(c, system('APPROVED'))).toBeNull();
    const inside = card({ state: 'APPROVED', column: { id: 'c1', title: 'x' }, columnTargets: ['APPROVED'] });
    expect(dropOn(inside, created())).toBeNull();
    expect(dropOn(inside, system('APPROVED'))).toEqual({ kind: 'COLUMN', columnId: null });
  });

  it('created column of a later step: a move, only for who may put cards in it', () => {
    const c = card({ state: 'TODO', moves: ['IN_PROGRESS', 'APPROVED'] });
    expect(dropOn(c, created())).toEqual({ kind: 'MOVE', to: 'APPROVED', columnId: 'c1' });
    expect(dropOn(c, created({ canPut: false }))).toBeNull();
    expect(dropOn(c, created({ baseState: 'SENT_TO_CLIENT' }))).toBeNull();
  });

  it('Pendência: in when it may be opened, out only to where it was', () => {
    expect(dropOn(card({ canOpenPendency: true }), system('PENDING'))).toEqual({ kind: 'OPEN_PENDENCY' });
    expect(dropOn(card(), system('PENDING'))).toBeNull();
    const stopped = card({
      state: 'PENDING',
      canResolvePendency: true,
      pendency: { title: 'x', since: '2026-12-01T12:00:00Z', returnsTo: 'IN_PROGRESS', dueDateIfSolvedToday: null },
    });
    expect(takes(stopped)).toEqual(['IN_PROGRESS']);
    expect(dropOn(stopped, system('IN_PROGRESS'))).toEqual({ kind: 'RESOLVE_PENDENCY' });
    expect(takes({ ...stopped, canResolvePendency: false })).toEqual([]);
  });

  it('the steps work as before: moves first, then the action allowed', () => {
    expect(dropOn(card({ state: 'DELIVERED', actions: ['START_REVIEW', 'APPROVE', 'REJECT'] }), system('IN_PROGRESS'))).toEqual({ kind: 'ACTION', action: 'REJECT' });
    expect(dropOn(card({ state: 'TODO', moves: ['ON_HOLD'] }), system('ON_HOLD'))).toEqual({ kind: 'MOVE', to: 'ON_HOLD' });
    expect(takes(card({ state: 'DELIVERED' }))).toEqual([]);
  });
});

describe('what a column asks for', () => {
  it('names what the task lacks', () => {
    const c = card({ partner: null, dueDate: null, hasSubmission: true });
    expect(missingFor(created({ requires: ['EXECUTOR', 'SUBMISSION', 'DUE_DATE'] }), c)).toBe(
      'Para ir para "Aguardar para envio", a tarefa precisa ter um executor e a tarefa precisa ter um prazo.',
    );
    expect(missingFor(created(), c)).toBeNull();
  });

  it('required fields must be filled in', () => {
    const field = (over: Partial<ColumnField>): ColumnField => ({ id: 'f', label: 'Campo', type: 'TEXT', required: true, options: [], ...over });
    expect(isFilled([field({})], { f: '  ' })).toBe(false);
    expect(isFilled([field({})], { f: 'ok' })).toBe(true);
    expect(isFilled([field({ type: 'CHECK' })], { f: false })).toBe(false);
    expect(isFilled([field({ required: false })], {})).toBe(true);
  });
});
