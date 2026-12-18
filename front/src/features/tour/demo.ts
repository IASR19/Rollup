import type { ActivityCard } from '@/features/activities/types';

/** Ids of the tour's sample rows: never real data, never sent to the server. */
export const DEMO_PREFIX = '__demo_';

export const isDemo = (row: { id: string }) => row.id.startsWith(DEMO_PREFIX);

function inDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * The sample task shown in "Minhas atividades" while the tour explains the list and the executor
 * has no task yet. Lives only on screen; the page blocks any action on it.
 */
export function demoActivity(): ActivityCard {
  return {
    id: `${DEMO_PREFIX}activity`,
    site: { id: `${DEMO_PREFIX}site`, siteCode: 'EX001', clientCode: 'EX-001', name: 'Site de exemplo', uf: 'SP', city: 'Cidade exemplo', kind: null, coverage: null },
    project: { id: `${DEMO_PREFIX}project`, name: 'Projeto de exemplo', confidential: false },
    projectDeliverableId: `${DEMO_PREFIX}deliverable`,
    deliverable: { typeId: `${DEMO_PREFIX}type`, code: 'EX', name: 'Documento de exemplo' },
    state: 'TODO',
    stateLabel: 'A fazer',
    revision: 0,
    reworkSource: null,
    partner: null,
    plannedDate: null,
    replannedDate: null,
    slaDueDate: inDays(5),
    dueDate: inDays(5),
    forecastDate: null,
    actualDate: null,
    availableAt: null,
    startedAt: null,
    lastDeliveredAt: null,
    overdue: false,
    packageReady: true,
    hasSubmission: false,
    blockedBy: null,
    awaitsClient: false,
    nextStep: null,
    deliveryReleased: true,
    deliveryReleasedAt: null,
    deliveryReleaseSource: null,
    actions: [],
    moves: [],
    column: null,
    columnLocked: false,
    columnTargets: [],
    pendency: null,
    canOpenPendency: false,
    canResolvePendency: false,
  };
}
