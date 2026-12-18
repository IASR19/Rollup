import type { ActivityState } from '@/features/projects/types';

import type { TimelineStep } from './types';

const DELIVERED: ActivityState[] = ['DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'];

/** Dates worth showing: only those still true in the current state (a returned document keeps the old ones). */
export function milestones(s: TimelineStep): { label: string; at: string }[] {
  const all: [string, string | null, boolean][] = [
    ['Iniciado', s.startedAt, s.state === 'IN_PROGRESS' || s.state === 'PENDING' || DELIVERED.includes(s.state)],
    ['Entregue', s.deliveredAt, DELIVERED.includes(s.state)],
    ['Aprovado', s.approvedAt, ['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(s.state)],
    ['Enviado ao cliente', s.sentAt, ['SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(s.state)],
    ['Aprovado pelo cliente', s.clientApprovedAt, s.state === 'CLIENT_APPROVED'],
  ];
  return all.flatMap(([label, at, valid]) => (valid && at ? [{ label, at }] : []));
}

/** Who does the step; the ones outside the Rollup flow have nobody to name. */
export function executorOf(s: TimelineStep): string | null {
  if (s.executor) return s.executor;
  return s.state === 'PRE_COMPLETED' || s.state === 'NOT_APPLICABLE' ? null : 'Sem executor ainda';
}
