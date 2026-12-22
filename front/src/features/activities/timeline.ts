import type { ActivityState } from '@/features/projects/types';

import type { TimelineStep, TrailKind } from './types';

const DELIVERED: ActivityState[] = ['DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'];

/**
 * Who did `kind`, from the trail when the user can see it: the first start (its date is the first
 * one too), the latest of the others (their dates are the current ones).
 */
function byOf(s: TimelineStep, kind: TrailKind): string | null {
  const all = (s.trail ?? []).flatMap((r) => r.entries).filter((e) => e.kind === kind);
  return (kind === 'STARTED' ? all[0] : all.at(-1))?.by ?? null;
}

/**
 * Dates worth showing: only those still true in the current state (a returned document keeps the
 * old ones), each with who did it when the trail says (the client's answer: who registered it).
 */
export function milestones(s: TimelineStep): { label: string; at: string; by: string | null; registered: boolean }[] {
  const all: [string, string | null, boolean, TrailKind][] = [
    ['Iniciado', s.startedAt, s.state === 'IN_PROGRESS' || s.state === 'PENDING' || DELIVERED.includes(s.state), 'STARTED'],
    ['Entregue', s.deliveredAt, DELIVERED.includes(s.state), 'DELIVERED'],
    ['Aprovado', s.approvedAt, ['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(s.state), 'APPROVED'],
    ['Enviado ao cliente', s.sentAt, ['SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(s.state), 'SENT'],
    ['Aprovado pelo cliente', s.clientApprovedAt, s.state === 'CLIENT_APPROVED', 'CLIENT_APPROVED'],
  ];
  return all.flatMap(([label, at, valid, kind]) => (valid && at ? [{ label, at, by: byOf(s, kind), registered: kind === 'CLIENT_APPROVED' }] : []));
}

/** Who does the step; the ones outside the Rollup flow have nobody to name. */
export function executorOf(s: TimelineStep): string | null {
  if (s.executor) return s.executor;
  return s.state === 'PRE_COMPLETED' || s.state === 'NOT_APPLICABLE' ? null : 'Sem executor ainda';
}
