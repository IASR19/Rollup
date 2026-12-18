import { type ActivityCard, actionForMove, type TransitionAction } from '@/features/activities/types';
import type { ActivityState } from '@/features/projects/types';

import type { BoardColumnView, ColumnField, ColumnRequirement, ColumnValues } from './types';

type Card = Pick<
  ActivityCard,
  'state' | 'actions' | 'moves' | 'column' | 'columnTargets' | 'pendency' | 'canOpenPendency' | 'canResolvePendency' | 'partner' | 'hasSubmission' | 'dueDate'
>;

/** The column a card is shown in; in a created column this user does not see, its step's own. */
export function columnKeyOf(card: Pick<Card, 'state' | 'column'>, keys: ReadonlySet<string>): string {
  return card.column && keys.has(card.column.id) ? card.column.id : card.state;
}

/** What dropping a card on a column means. */
export type Drop =
  /** In (or, with null, out of) a created column of the step it is in. */
  | { kind: 'COLUMN'; columnId: string | null }
  /** The admin takes it to a later step, straight into a created column when there is one. */
  | { kind: 'MOVE'; to: ActivityState; columnId?: string }
  | { kind: 'ACTION'; action: TransitionAction }
  | { kind: 'OPEN_PENDENCY' }
  | { kind: 'RESOLVE_PENDENCY' };

/** null = the column does not take this card. The API decides again; this only guides the hand. */
export function dropOn(card: Card, column: BoardColumnView): Drop | null {
  const to = column.baseState;
  if (column.custom) {
    if (column.key === card.column?.id) return null;
    if (card.columnTargets.includes(column.key)) return { kind: 'COLUMN', columnId: column.key };
    return column.canPut && to !== card.state && card.moves.includes(to) ? { kind: 'MOVE', to, columnId: column.key } : null;
  }
  if (to === card.state) return card.column && card.columnTargets.includes(to) ? { kind: 'COLUMN', columnId: null } : null;
  if (to === 'PENDING') return card.canOpenPendency ? { kind: 'OPEN_PENDENCY' } : null;
  if (card.state === 'PENDING') return card.canResolvePendency && card.pendency?.returnsTo === to ? { kind: 'RESOLVE_PENDENCY' } : null;
  if (card.moves.includes(to)) return { kind: 'MOVE', to };
  const action = actionForMove(card.state, to);
  return action && card.actions.includes(action) ? { kind: 'ACTION', action } : null;
}

const LACKS: Record<ColumnRequirement, string> = {
  EXECUTOR: 'a tarefa precisa ter um executor',
  SUBMISSION: 'a tarefa precisa ter o arquivo da revisão atual',
  DUE_DATE: 'a tarefa precisa ter um prazo',
};

/** What the task still lacks to enter the column (same text as the API); null = nothing. */
export function missingFor(column: Pick<BoardColumnView, 'title' | 'requires'>, card: Pick<Card, 'partner' | 'hasSubmission' | 'dueDate'>): string | null {
  const ok: Record<ColumnRequirement, boolean> = { EXECUTOR: card.partner !== null, SUBMISSION: card.hasSubmission, DUE_DATE: card.dueDate !== null };
  const lacks = column.requires.filter((r) => !ok[r]).map((r) => LACKS[r]);
  return lacks.length ? `Para ir para "${column.title}", ${lacks.join(' e ')}.` : null;
}

/** Every required field is filled in. */
export function isFilled(fields: ColumnField[], values: ColumnValues): boolean {
  return fields.every((f) => {
    const v = values[f.id];
    return !f.required || (typeof v === 'string' ? v.trim() !== '' : v === true);
  });
}
