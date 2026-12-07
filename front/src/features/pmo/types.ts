export type PmoStatus = 'NEW' | 'UPDATED' | 'SYNCED';

export const STATUS_LABEL: Record<PmoStatus, string> = {
  NEW: 'Novo',
  UPDATED: 'Com atualização',
  SYNCED: 'Em dia',
};

export interface PmoScope {
  intervention?: string;
  workType?: string;
  pmtsType?: string;
  category?: string;
  technology?: string;
  frequencies?: string;
  existingTechnologies?: string;
  finalTechnologies?: string;
  structure?: string;
  cabinet?: string;
  transport?: string;
  objective?: string;
  program?: string;
}

export type PoKey = 'equipment' | 'survey' | 'project' | 'installer' | 'integrator';

export const PO_LABEL: Record<PoKey, string> = {
  equipment: 'Equipamento',
  survey: 'Vistoria',
  project: 'Projeto',
  installer: 'Instalação',
  integrator: 'Integração',
};

export interface PmoSite {
  id: string;
  pmts: string;
  kind: 'SN' | 'AS' | null;
  siteCode: string | null;
  name: string | null;
  uf: string | null;
  city: string | null;
  region: string | null;
  towerOwner: string | null;
  latitude: number | null;
  longitude: number | null;
  metaMonth: string | null;
  stage: string | null;
  reference: string | null;
  projectVendor: string | null;
  poEquipment: string | null;
  poSurvey: string | null;
  poProject: string | null;
  poInstaller: string | null;
  poIntegrator: string | null;
  scope: PmoScope;
  light: string | null;
  daysInStage: number | null;
  inSheet: boolean;
  changedAt: string;
  projects: { id: string; name: string }[];
  status: PmoStatus | null;
  siteId: string | null;
  changes: string[];
}

export interface Bucket {
  key: string | null;
  total: number;
  sn: number;
  as: number;
}

export interface PmoImportRow {
  id: string;
  fileName: string;
  total: number;
  added: number;
  changed: number;
  unchanged: number;
  removed: number;
  createdAt: string;
  by: string | null;
}

export interface PmoSummary {
  lastImport: PmoImportRow | null;
  totals: { total: number; sn: number; as: number; recent: number; outOfSheet: number };
  status: Record<PmoStatus, number> | null;
  po: Record<PoKey, { ok: number; nok: number; none: number }>;
  months: Bucket[];
  stages: Bucket[];
  ufs: Bucket[];
  lights: Bucket[];
  references: Bucket[];
  pmtsTypes: Bucket[];
  vendors: Bucket[];
  regions: Bucket[];
}

export interface PmoImportResult {
  id: string;
  total: number;
  added: number;
  changed: number;
  unchanged: number;
  removed: number;
  repeated: string[];
}

export interface PmoPullResult {
  selected: number;
  alreadySynced: number;
  created: number;
  updated: number;
  linked: number;
  newTargets: string[];
  errors: { pmts: string; messages: string[] }[];
}

export interface PmoFilters {
  search: string;
  kind: string;
  uf: string;
  region: string;
  stage: string;
  metaMonth: string;
  poProject: string;
  reference: string;
  pmtsType: string;
  light: string;
  projectVendor: string;
  recent: string;
  inSheet: string;
}

export const EMPTY_FILTERS: PmoFilters = {
  search: '',
  kind: '',
  uf: '',
  region: '',
  stage: '',
  metaMonth: '',
  poProject: '',
  reference: '',
  pmtsType: '',
  light: '',
  projectVendor: '',
  recent: '',
  inSheet: '',
};

/** Light of the stage → chip tone (always shown with its label). */
export function lightTone(light: string | null): 'red' | 'yellow' | 'green' | 'neutral' {
  const l = (light ?? '').toUpperCase();
  if (l === 'VERMELHO') return 'red';
  if (l === 'AMARELO') return 'yellow';
  if (l === 'VERDE') return 'green';
  return 'neutral';
}

/** What will be installed and done on the site, as the PMO describes it. */
export function scopeFacts(scope: PmoScope): [string, string | undefined][] {
  return [
    ['Tipo de PMTS', [scope.pmtsType, scope.category].filter(Boolean).join(' · ')],
    ['Intervenção', [scope.intervention, scope.workType].filter(Boolean).join(' · ')],
    ['Tecnologias existentes', scope.existingTechnologies],
    ['Instalar', [scope.technology, scope.frequencies].filter(Boolean).join(' · ')],
    ['Tecnologias finais', scope.finalTechnologies?.replace(/\|/g, ' · ').replace(/:/g, ' ')],
    ['Estrutura', scope.structure],
    ['Gabinete', scope.cabinet],
    ['Transmissão', scope.transport],
    ['Objetivo', [scope.objective, scope.program].filter(Boolean).join(' · ')],
  ];
}

