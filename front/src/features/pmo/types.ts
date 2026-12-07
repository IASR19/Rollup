export type PmoStatus = 'NEW' | 'UPDATED' | 'SYNCED';

export const STATUS_LABEL: Record<PmoStatus, string> = {
  NEW: 'Novo',
  UPDATED: 'Com atualização',
  SYNCED: 'Em dia',
};

/**
 * Every column of the sheet that says what will be done on the site, grouped as shown on screen.
 * Same keys and labels as the API (pmo.rules.ts).
 */
export const SCOPE_GROUPS = [
  {
    title: 'Intervenção',
    fields: [
      ['pmtsType', 'Tipo de PMTS'],
      ['category', 'Categoria'],
      ['intervention', 'Intervenção'],
      ['workType', 'Tipo de obra'],
      ['modality', 'Modalidade'],
      ['coverage', 'Cobertura'],
      ['ranSharing', 'RAN sharing'],
    ],
  },
  {
    title: 'Rádio',
    fields: [
      ['existingTechnologies', 'Tecnologias existentes'],
      ['technology', 'Tecnologia a instalar'],
      ['frequencies', 'Frequências a instalar'],
      ['finalTechnologies', 'Tecnologias finais'],
      ['mimo', 'MIMO'],
      ['remoteRru', 'RRU remota'],
      ['equipmentNotes', 'Equipamento (observação da obra)'],
      ['itemsToRemove', 'Itens a retirar'],
      ['cityBandwidth', 'Banda por frequência (município)'],
    ],
  },
  {
    title: 'Infraestrutura',
    fields: [
      ['structure', 'Estrutura'],
      ['cabinet', 'Tipo de gabinete'],
      ['cabinetNew', 'Gabinete novo ou existente'],
      ['cabinetFence', 'Gradil do gabinete'],
      ['cabinetStep', 'Step do gabinete'],
      ['cabinetSharing', 'Gabinete sharing, vendor ou reuso'],
      ['cabinetOwner', 'Detentora do gabinete'],
      ['cabinetMaker', 'Fabricante do gabinete'],
      ['infraSupplier', 'Fornecedor de infra'],
      ['alarm', 'Alarme'],
    ],
  },
  {
    title: 'Transmissão',
    fields: [
      ['transport', 'Solução de transmissão'],
      ['transportStatus', 'Status da transmissão'],
    ],
  },
  {
    title: 'Engenharia',
    fields: [
      ['engStatus', 'Status da engenharia'],
      ['engPending', 'Pendência da engenharia'],
    ],
  },
  {
    title: 'Objetivo',
    fields: [
      ['objective', 'Objetivo'],
      ['macroObjective', 'Objetivo macro'],
      ['program', 'Programa'],
      ['subProgram', 'Subprograma'],
      ['megaProject', 'Mega projeto'],
      ['synergy', 'PMTS em sinergia'],
      ['siteNotes', 'Observação do site'],
    ],
  },
] as const;

export type ScopeKey = (typeof SCOPE_GROUPS)[number]['fields'][number][0];
export type PmoScope = Partial<Record<ScopeKey, string>>;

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

/** The filled scope fields of a PMTS, by group (empty groups left out). */
export function scopeGroups(scope: PmoScope): { title: string; items: [string, string][] }[] {
  return SCOPE_GROUPS.map((g) => ({
    title: g.title,
    items: g.fields
      .map(([key, label]): [string, string] => {
        const value = scope[key] ?? '';
        // "3G:2100|4G:700/2600" → "3G 2100 · 4G 700/2600"
        return [label, key === 'finalTechnologies' ? value.replace(/\|/g, ' · ').replace(/:/g, ' ') : value];
      })
      .filter(([, v]) => v !== ''),
  })).filter((g) => g.items.length > 0);
}
