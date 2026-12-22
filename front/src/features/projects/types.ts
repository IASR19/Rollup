import type { FileItem } from '@/features/activities/types';
import type { ExecutiveProject, NextStep } from '@/features/pmo/types';
import type { Tone } from '@/theme/tokens';

export type DependencyTrigger = 'INTERNAL_APPROVAL' | 'CLIENT_APPROVAL';

export const TRIGGER_LABEL: Record<DependencyTrigger, string> = {
  INTERNAL_APPROVAL: 'Aprovação interna do documento anterior',
  CLIENT_APPROVAL: 'Aprovação do cliente do documento anterior',
};

export type ActivityState =
  'BLOCKED' | 'ON_HOLD' | 'TODO' | 'IN_PROGRESS' | 'PENDING' | 'DELIVERED' | 'IN_REVIEW' | 'APPROVED' | 'SENT_TO_CLIENT' | 'CLIENT_APPROVED' | 'PRE_COMPLETED' | 'NOT_APPLICABLE';

/** Situation of a step in a site's flow (admin). */
export type FlowStatus = 'ACTIVE' | 'PRE_COMPLETED' | 'NOT_APPLICABLE';

export const FLOW_LABEL: Record<FlowStatus, string> = {
  ACTIVE: 'No fluxo deste site',
  PRE_COMPLETED: 'Já concluída (antes do Rollup)',
  NOT_APPLICABLE: 'Não se aplica a este site',
};

export function flowStatusOf(state: ActivityState): FlowStatus {
  return state === 'PRE_COMPLETED' || state === 'NOT_APPLICABLE' ? state : 'ACTIVE';
}

/** Kanban columns, in the default order (steps outside the flow are not on the board). */
export const STATE_ORDER: ActivityState[] = ['BLOCKED', 'ON_HOLD', 'TODO', 'IN_PROGRESS', 'PENDING', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'];

export const STATE_LABEL: Record<ActivityState, string> = {
  BLOCKED: 'Aguardando liberação',
  ON_HOLD: 'On hold',
  TODO: 'A fazer',
  IN_PROGRESS: 'Em andamento',
  PENDING: 'Pendência',
  DELIVERED: 'Entregue',
  IN_REVIEW: 'Em revisão',
  APPROVED: 'Aprovado',
  SENT_TO_CLIENT: 'Enviado ao cliente',
  CLIENT_APPROVED: 'Aprovado pelo cliente',
  PRE_COMPLETED: 'Já concluída',
  NOT_APPLICABLE: 'Não se aplica',
};

export const STATE_TONE: Record<ActivityState, Tone> = {
  BLOCKED: 'neutral',
  ON_HOLD: 'neutral',
  TODO: 'blue',
  IN_PROGRESS: 'yellow',
  PENDING: 'red',
  DELIVERED: 'blue',
  IN_REVIEW: 'yellow',
  APPROVED: 'green',
  SENT_TO_CLIENT: 'lime',
  CLIENT_APPROVED: 'green',
  PRE_COMPLETED: 'neutral',
  NOT_APPLICABLE: 'neutral',
};

/** Not delivered yet: the executor can still be set or changed (same as the API). */
export const OPEN_STATES: ActivityState[] = ['BLOCKED', 'ON_HOLD', 'TODO', 'IN_PROGRESS', 'PENDING'];

export const DONE_STATES: ActivityState[] = ['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'];

export const STRUCTURE_LABEL: Record<string, string> = {
  GREENFIELD: 'Greenfield',
  ROOFTOP: 'Rooftop',
};

export interface PipelineItem {
  id: string;
  deliverableTypeId: string;
  code: string;
  name: string;
  position: number;
  slaBusinessDays: number;
  /** Paid to the executor per client-approved document, in cents (admin only; 0 = not set). */
  priceCents?: number;
  /** The document type can have the AI pre-review (set in the Catálogo). */
  aiReviewCapable: boolean;
  /** AI pre-review of this document in this project. */
  aiReviewEnabled?: boolean;
  /** Runs alongside the step before it: both wait for the same earlier step (e.g. PPI and BOQ). */
  parallelWithPrevious?: boolean;
}

export interface ProjectSummary {
  id: string;
  name: string;
  nickname: string;
  clientName: string;
  vendorName: string | null;
  startDate: string | null;
  endDate: string | null;
  confidential: boolean;
  active: boolean;
  dependencyTrigger: DependencyTrigger;
  notes: string | null;
  createdAt: string;
  siteCount: number;
}

export interface ProjectDetail extends ProjectSummary {
  pipeline: PipelineItem[];
  targets: { id: string; month: string; siteCount: number }[];
  rejectionCategories: { id: string; label: string; active: boolean }[];
  attachmentFields: { id: string; label: string; active: boolean }[];
  checklist: {
    id: string;
    deliverableTypeId: string;
    label: string;
    active: boolean;
  }[];
}

export interface SiteActivity {
  id: string;
  projectDeliverableId: string;
  deliverableCode: string;
  deliverableName: string;
  state: ActivityState;
  stateLabel: string;
  revision: number;
  reworkSource: 'INTERNAL' | 'CLIENT' | null;
  partner: { id: string; name: string } | null;
  plannedDate: string | null;
  replannedDate: string | null;
  forecastDate: string | null;
  actualDate: string | null;
  slaDueDate: string | null;
  /** Effective deadline: replanned → planned → SLA. */
  dueDate: string | null;
  deliveryReleased: boolean;
  deliveryReleaseSource: 'AUTO' | 'MANUAL' | null;
  /** The step can still leave the flow / come back (nothing delivered yet). */
  flowEditable: boolean;
}

export interface SiteRow {
  id: string;
  clientCode: string;
  siteCode: string;
  name: string | null;
  uf: string;
  city: string | null;
  region: string | null;
  structureType: string | null;
  towerOwner: string | null;
  latitude: number | null;
  longitude: number | null;
  scope: { id: string; name: string } | null;
  scopeDetail: string | null;
  target: { id: string; month: string } | null;
  demandReceivedAt: string;
  inputPackageReadyAt: string | null;
  stage: string;
  stageLabel: string;
  notes: string | null;
  updatedAt: string;
  activities: SiteActivity[];
  /** The PMTS of the latest PMO sheet behind the site (same client code), if any. */
  pmo: { id: string; nextStep: NextStep | null; executiveProject: ExecutiveProject } | null;
}

export interface SitesPage {
  items: SiteRow[];
  total: number;
  page: number;
  pageSize: number;
  pipeline: PipelineItem[];
}

export interface SiteHistoryItem {
  id: string;
  activityId: string;
  kind: 'STATE' | 'ASSIGN' | 'DATES' | 'FORECAST' | 'RELEASE' | 'FLOW';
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

export interface SiteDetail extends Omit<SiteRow, 'activities'> {
  project: { id: string; name: string; dependencyTrigger: DependencyTrigger };
  pipeline: PipelineItem[];
  activities: SiteActivity[];
  inputPackage: FileItem[];
  attachmentFields: { id: string; name: string }[];
  history: SiteHistoryItem[];
}

export interface Lookups {
  projects: { id: string; name: string; active: boolean }[];
  scopes: { id: string; name: string }[];
  deliverableTypes: { id: string; code: string; name: string }[];
  pipelines: {
    projectId: string;
    deliverableTypeId: string;
    position: number;
  }[];
  targets: { id: string; projectId: string; month: string }[];
  ufs: string[];
  regions: string[];
  partners?: { id: string; name: string; active: boolean }[];
}

export interface CatalogItem {
  id: string;
  name: string;
  active: boolean;
}

export interface DeliverableTypeItem extends CatalogItem {
  code: string;
  aiReviewCapable: boolean;
  aiFileExtensions: string[];
  aiReportSheets: string[];
  aiDocumentDescription: string | null;
}

export function revisionLabel(revision: number) {
  return `REV${String(revision).padStart(2, '0')}`;
}

/** Stage filter options for a project pipeline. */
export function stageOptions(pipeline: PipelineItem[]) {
  return [
    { value: 'DEMAND', label: 'Demanda recebida' },
    { value: 'PACKAGE_READY', label: 'Pacote de entrada pronto' },
    ...pipeline.map((p) => ({ value: `DELIV:${p.id}`, label: `Em ${p.name}` })),
    { value: 'SENT_TO_CLIENT', label: 'Enviado ao cliente' },
    { value: 'CLIENT_APPROVED', label: 'Aprovado pelo cliente' },
  ];
}
