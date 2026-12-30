import type { ActivityAiReview } from '@/features/ai-review/types';
import type { ColumnField } from '@/features/board/types';
import type { ActivityState } from '@/features/projects/types';

export type TransitionAction = 'START' | 'DELIVER' | 'START_REVIEW' | 'APPROVE' | 'REJECT' | 'SEND_TO_CLIENT' | 'CLIENT_APPROVE' | 'CLIENT_RETURN' | 'RECALL';

export const ACTION_LABEL: Record<TransitionAction, string> = {
  START: 'Iniciar',
  DELIVER: 'Entregar',
  START_REVIEW: 'Iniciar revisão',
  APPROVE: 'Aprovar',
  REJECT: 'Reprovar',
  SEND_TO_CLIENT: 'Marcar como enviado ao cliente',
  CLIENT_APPROVE: 'Registrar aprovação do cliente',
  CLIENT_RETURN: 'Registrar devolução do cliente',
  RECALL: 'Resgatar entrega',
};

/** Same table as the API (pipeline.rules.ts): the state each action leaves from / goes to. */
const FROM: Record<TransitionAction, ActivityState[]> = {
  // A step waiting for release can be started early (parallel work).
  START: ['TODO', 'BLOCKED'],
  DELIVER: ['IN_PROGRESS'],
  START_REVIEW: ['DELIVERED'],
  APPROVE: ['DELIVERED', 'IN_REVIEW'],
  REJECT: ['DELIVERED', 'IN_REVIEW'],
  SEND_TO_CLIENT: ['APPROVED'],
  CLIENT_APPROVE: ['SENT_TO_CLIENT'],
  CLIENT_RETURN: ['SENT_TO_CLIENT'],
  // Executor takes back a delivery nobody has started reviewing (listed last: drags keep REJECT).
  RECALL: ['DELIVERED'],
};

const TO: Record<TransitionAction, ActivityState> = {
  START: 'IN_PROGRESS',
  DELIVER: 'DELIVERED',
  START_REVIEW: 'IN_REVIEW',
  APPROVE: 'APPROVED',
  REJECT: 'IN_PROGRESS',
  SEND_TO_CLIENT: 'SENT_TO_CLIENT',
  CLIENT_APPROVE: 'CLIENT_APPROVED',
  CLIENT_RETURN: 'IN_PROGRESS',
  RECALL: 'IN_PROGRESS',
};

/** Kanban: the action a drag from one column to another means. Dropping on "Em andamento" from a
 * review column means a rejection (the only way back). */
export function actionForMove(from: ActivityState, to: ActivityState): TransitionAction | null {
  const actions = Object.keys(FROM) as TransitionAction[];
  return actions.find((a) => FROM[a].includes(from) && TO[a] === to) ?? null;
}

export function targetState(action: TransitionAction): ActivityState {
  return TO[action];
}

const FORWARD: TransitionAction[] = ['START', 'DELIVER', 'START_REVIEW', 'APPROVE', 'SEND_TO_CLIENT', 'CLIENT_APPROVE'];

/**
 * Same as the API (pipeline.rules.ts): the forward actions an admin move records (shortest path).
 * [] = no action: the release (Aguardando liberação → A fazer), or in and out of On hold.
 */
export function movePath(from: ActivityState, to: ActivityState): TransitionAction[] | null {
  if (from === 'BLOCKED' && to === 'TODO') return [];
  if (from === 'TODO' && to === 'ON_HOLD') return [];
  if (from === 'ON_HOLD' && to === 'TODO') return [];
  // A card on hold moves on as if it were in A fazer.
  const start = from === 'ON_HOLD' ? 'TODO' : from;
  const queue: { state: ActivityState; path: TransitionAction[] }[] = [{ state: start, path: [] }];
  const seen = new Set<ActivityState>([start]);
  while (queue.length) {
    const { state, path } = queue.shift()!;
    for (const action of FORWARD) {
      if (!FROM[action].includes(state) || seen.has(TO[action])) continue;
      const next = [...path, action];
      if (TO[action] === to) return next;
      seen.add(TO[action]);
      queue.push({ state: TO[action], path: next });
    }
  }
  return null;
}

/** One thing the internal review checks on a document (project configuration). */
export interface ChecklistItem {
  id: string;
  label: string;
}

/** Same rule as the API (I37): the internal review answers every item; what is not in `met` is not ok. */
export const checklistAnswers = (items: ChecklistItem[], met: string[]) => (items.length ? items.map((i) => ({ itemId: i.id, ok: met.includes(i.id) })) : undefined);

/** Actions that need a category and a reason. */
export const NEEDS_REASON: TransitionAction[] = ['REJECT', 'CLIENT_RETURN'];

export interface FileItem {
  id: string;
  kind: 'INPUT_PACKAGE' | 'SUBMISSION' | 'REVIEW_ATTACHMENT';
  name: string;
  originalName: string;
  extension: string;
  sizeBytes: number;
  revision: number | null;
  note: string | null;
  uploadedAt: string | null;
  uploadedBy: string | null;
  /** Input package: named slot (null = "Outros"). */
  field?: { id: string; name: string } | null;
  /** Task of a delivery or task attachment (null = whole site): reaches it and the later steps. */
  activity?: { id: string; deliverableName: string } | null;
}

export interface ActivityCard {
  id: string;
  site: {
    id: string;
    siteCode: string;
    clientCode: string;
    name: string | null;
    uf: string;
    city: string | null;
    /** SN or AS, from the PMO sheet; null when the site did not come from it. */
    kind: string | null;
    /** Coverage from the PMO sheet: Outdoor, Indoor, SmallCell… (null: not from the PMO). */
    coverage: string | null;
  };
  project: { id: string; name: string; confidential: boolean };
  projectDeliverableId: string;
  deliverable: { typeId: string; code: string; name: string };
  state: ActivityState;
  stateLabel: string;
  revision: number;
  reworkSource: 'INTERNAL' | 'CLIENT' | null;
  partner: { id: string; name: string } | null;
  plannedDate: string | null;
  replannedDate: string | null;
  slaDueDate: string | null;
  dueDate: string | null;
  forecastDate: string | null;
  actualDate: string | null;
  availableAt: string | null;
  startedAt: string | null;
  lastDeliveredAt: string | null;
  overdue: boolean;
  packageReady: boolean;
  hasSubmission: boolean;
  /** Step this one waits for while the delivery is not released. */
  blockedBy: string | null;
  /** Only the client's approval of `blockedBy` releases it: no early start, no release by hand. */
  awaitsClient: boolean;
  /**
   * Admin only (empty for the others): the open steps that come next on the site, and who does each
   * (null: nobody yet). More than one when they run in parallel (PPI and BOQ after the Pré-Solução).
   */
  nextSteps: { id: string; name: string; partner: { id: string; name: string } | null }[];
  deliveryReleased: boolean;
  deliveryReleasedAt: string | null;
  deliveryReleaseSource: 'AUTO' | 'MANUAL' | null;
  actions: TransitionAction[];
  /** Columns an admin may move the card to in the executor's place (board); empty for everyone else. */
  moves: ActivityState[];
  /** Created column of the board it is in, when this user may see that column. */
  column: { id: string; title: string } | null;
  /** In a created column this user may not take it out of: nothing moves it. */
  columnLocked: boolean;
  /** Created columns it may go to without changing its step; its step's own key = out of the column. */
  columnTargets: string[];
  /** What stops the task (Pendência) and where it goes back to. */
  pendency: { title: string; since: string; returnsTo: ActivityState; dueDateIfSolvedToday: string | null } | null;
  canOpenPendency: boolean;
  canResolvePendency: boolean;
}

/** Who has to act to solve a pendency. */
export type PendencyOwner = 'PARTNER' | 'ROLLUP' | 'CLIENT';

export const PENDENCY_OWNER_LABEL: Record<PendencyOwner, string> = { CLIENT: 'Cliente', ROLLUP: 'Equipe Rollup', PARTNER: 'Executor' };

export interface Pendency {
  id: string;
  open: boolean;
  title: string;
  description: string | null;
  owner: PendencyOwner;
  raisedOn: string | null;
  reportedTo: string | null;
  openedAt: string;
  openedBy: string | null;
  solvedBy: string | null;
  solvedOn: string | null;
  resolution: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

/** Longest comment or delivery note the API takes. */
export const NOTE_MAX = 2000;

/** One message of the task's discussion; `step` says where it was written (this task or an earlier one). */
export interface TaskComment {
  id: string;
  /** DELIVERY: the note left when delivering. */
  kind: 'COMMENT' | 'DELIVERY';
  text: string;
  revision: number;
  createdAt: string;
  step: { id: string; name: string };
  author: string;
  /** Executor company of the author (null: the Rollup team). */
  company: string | null;
  mine: boolean;
}

export interface ActivityHistoryItem {
  id: string;
  kind: 'STATE' | 'ASSIGN' | 'DATES' | 'FORECAST' | 'RELEASE' | 'FLOW' | 'COLUMN';
  fromState: ActivityState | null;
  toState: ActivityState | null;
  revision: number;
  action: string | null;
  reason: string | null;
  category: string | null;
  data: Record<string, unknown> | null;
  createdAt: string;
  userName: string | null;
}

/** One step of the site: who does it and when it moved (dates of a past revision may remain after a return). */
/** One thing that happened to a revision of a task (see the API's activity-trail.ts). */
export type TrailKind =
  'STARTED' | 'DELIVERED' | 'RECALLED' | 'REVIEW_STARTED' | 'APPROVED' | 'REJECTED' | 'SENT' | 'CLIENT_APPROVED' | 'CLIENT_RETURNED' | 'PENDING' | 'PENDING_SOLVED' | 'RELEASED';

export interface TrailEntry {
  kind: TrailKind;
  at: string;
  /** Who did it (null: the system; "Equipe Rollup" for an executor looking at the team's actions). */
  by: string | null;
  /** Done by the team on the board in the executor's place. */
  byTeamMove: boolean;
  category: string | null;
  reason: string | null;
  /** Delivered: who uploaded the files, when not only who delivered. */
  uploadedBy: string[];
}

export interface TrailRound {
  revision: number;
  entries: TrailEntry[];
}

export interface TimelineStep {
  id: string;
  code: string;
  name: string;
  state: ActivityState;
  stateLabel: string;
  executor: string | null;
  startedAt: string | null;
  deliveredAt: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  clientApprovedAt: string | null;
  /** Each revision and who did what (admin and PMO: every step; the executor: only their task). */
  trail?: TrailRound[];
}

export interface ActivityDetail extends ActivityCard {
  site: ActivityCard['site'] & {
    /** What will be done on the site (catalog scope and its detail, e.g. from the PMO sheet). */
    scope: string | null;
    scopeDetail: string | null;
    towerOwner: string | null;
  };
  pipeline: TimelineStep[];
  submissions: FileItem[];
  inputPackage: FileItem[];
  /** Deliveries and task attachments of the earlier steps of the site (see `activity`). */
  previousFiles: FileItem[];
  /** Every pendency the task had, the newest first. */
  pendencies: Pendency[];
  /** Where this user may put it on the board (`columnTargets`), with what each column asks for. */
  columnOptions: { key: string; title: string; fields: ColumnField[]; missing: string | null }[];
  rejectionCategories: { id: string; name: string }[];
  /** Admin only: what the internal review of this document has to answer. */
  checklist: ChecklistItem[];
  allowedExtensions: string[];
  /** Admin only: the project's attachment fields. */
  attachmentFields: { id: string; name: string }[];
  history: ActivityHistoryItem[];
  /** AI pre-review gate of the first delivery (details: GET /activities/:id/ai-review). */
  aiReview: ActivityAiReview;
}

export interface ActivityList {
  items: ActivityCard[];
  truncated: boolean;
  limit: number;
  /** Admin board: open tasks with no executor yet (same filters, executor filter ignored). */
  unassigned?: number;
}

export interface ActivitySummary {
  byState: Partial<Record<ActivityState, number>>;
  overdue: number;
  rework: number;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })} ${units[unit]}`;
}
