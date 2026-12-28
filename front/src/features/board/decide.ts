import type { NextPartner } from '@/features/activities/queries';
import { type ActivityCard, checklistAnswers, type ChecklistItem, type TransitionAction } from '@/features/activities/types';
import { type ActivityState, type DependencyTrigger, OPEN_STATES } from '@/features/projects/types';
import { api, errorMessage } from '@/shared/api/client';

export type Decision = 'APPROVE' | 'REJECT';

/** Approving takes the card to this column; rejecting (or the client's return) is this action. */
const ANSWERS: Partial<Record<ActivityState, { approved: ActivityState; reject: TransitionAction }>> = {
  DELIVERED: { approved: 'APPROVED', reject: 'REJECT' },
  IN_REVIEW: { approved: 'APPROVED', reject: 'REJECT' },
  SENT_TO_CLIENT: { approved: 'CLIENT_APPROVED', reject: 'CLIENT_RETURN' },
};

/**
 * What a selected card is for: work still with the executor is assigned (or deleted); a delivery, or
 * a document sent to the client, is approved or rejected. null = neither, so it is not selected.
 */
export type SelectionKind = 'ASSIGN' | 'DECIDE';

export function selectionKind(card: Pick<ActivityCard, 'state' | 'moves' | 'actions'>): SelectionKind | null {
  if (OPEN_STATES.includes(card.state)) return 'ASSIGN';
  const answer = ANSWERS[card.state];
  return answer && card.moves.includes(answer.approved) && card.actions.includes(answer.reject) ? 'DECIDE' : null;
}

/** The answer is the client's (the document was sent), not our internal review. */
export const isClientAnswer = (card: Pick<ActivityCard, 'state'>) => card.state === 'SENT_TO_CLIENT';

/**
 * Next steps with no executor that approving this card releases: always on the client's approval; on
 * the internal one, only in projects where it is what releases the next step.
 */
export function stepsToAssign(card: Pick<ActivityCard, 'state' | 'nextSteps'>, trigger: DependencyTrigger | undefined) {
  return isClientAnswer(card) || trigger === 'INTERNAL_APPROVAL' ? card.nextSteps.filter((s) => !s.partner) : [];
}

export interface Rejection {
  categoryId: string;
  reason: string;
  /** Checklist items that are ok (internal review). */
  met: string[];
}

export interface DecideInput {
  trigger: DependencyTrigger | undefined;
  decision: Decision;
  cards: ActivityCard[];
  /** By card id (rejecting). */
  rejections: Record<string, Rejection>;
  checklistOf: (card: ActivityCard) => ChecklistItem[];
  /** Executor chosen for a next step, by step id (approving; none = assigned later). */
  partnerOf: Record<string, string>;
  onProgress?: (done: number) => void;
}

export interface DecideResult {
  done: string[];
  /** Why each card was refused, by card id. */
  failed: Record<string, string>;
}

/**
 * Decides the cards one by one with the same calls as a single card on the board, so the rules, the
 * history and the e-mails are the same. A refused card does not stop the others.
 */
export async function decideAll({ trigger, decision, cards, rejections, checklistOf, partnerOf, onProgress }: DecideInput): Promise<DecideResult> {
  const result: DecideResult = { done: [], failed: {} };
  for (const card of cards) {
    // The board only sends cards that wait for an answer (selectionKind).
    const answer = ANSWERS[card.state]!;
    try {
      if (decision === 'REJECT') {
        const { categoryId, reason, met } = rejections[card.id];
        await api.post(`/activities/${card.id}/transitions`, {
          action: answer.reject,
          expectedState: card.state,
          rejectionCategoryId: categoryId,
          reason: reason.trim(),
          checklist: isClientAnswer(card) ? undefined : checklistAnswers(checklistOf(card), met),
        });
      } else {
        const chosen: NextPartner[] = stepsToAssign(card, trigger)
          .filter((s) => partnerOf[s.id])
          .map((s) => ({ activityId: s.id, partnerId: partnerOf[s.id] }));
        await api.post(`/activities/${card.id}/move`, {
          to: answer.approved,
          expectedState: card.state,
          nextPartners: chosen.length ? chosen : undefined,
        });
      }
      result.done.push(card.id);
    } catch (e) {
      result.failed[card.id] = errorMessage(e);
    }
    onProgress?.(result.done.length + Object.keys(result.failed).length);
  }
  return result;
}
