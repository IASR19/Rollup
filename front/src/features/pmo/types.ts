import type { SlicerSelection } from './slicers';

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

/** What is left for us (documentation) on a PMTS, in the order of the work. */
export type NextStep = 'ACQUISITION' | 'SURVEY' | 'SOLUTION' | 'SOLUTION_CLIENT' | 'PPI' | 'DONE';

export const NEXT_STEPS: NextStep[] = ['ACQUISITION', 'SURVEY', 'SOLUTION', 'SOLUTION_CLIENT', 'PPI', 'DONE'];

export const NEXT_STEP_LABEL: Record<NextStep, string> = {
  ACQUISITION: 'Aguardando aquisição',
  SURVEY: 'Aguardando vistoria',
  SOLUTION: 'Fazer Pré-Solução',
  SOLUTION_CLIENT: 'Pré-Solução com o cliente',
  PPI: 'Fazer PPI',
  DONE: 'Documentação concluída',
};

export const NEXT_STEP_TONE: Record<NextStep, 'neutral' | 'blue' | 'yellow' | 'green'> = {
  ACQUISITION: 'neutral',
  SURVEY: 'neutral',
  SOLUTION: 'blue',
  SOLUTION_CLIENT: 'yellow',
  PPI: 'blue',
  DONE: 'green',
};

/** Documents whose status interno (on Rollup's board) is shown. Same keys as the API (pmo-board.ts). */
export const BOARD_DOCS = ['wr', 'ppi', 'boq'] as const;
export type BoardDoc = (typeof BOARD_DOCS)[number];

export const BOARD_DOC_LABEL: Record<BoardDoc, string> = { wr: 'WR', ppi: 'PPI', boq: 'BOQ' };

/** Filter of the list for each document. */
export const BOARD_FILTER = { wr: 'boardWr', ppi: 'boardPpi', boq: 'boardBoq' } as const;

/** Where a document is on the board, in the order of the work. */
export const INTERNAL_STATUSES = ['TO_RELEASE', 'ON_HOLD', 'TODO', 'PENDING', 'DOING', 'REVIEW', 'TO_SEND', 'CLIENT', 'DONE', 'NOT_APPLICABLE'] as const;
export type InternalStatus = (typeof INTERNAL_STATUSES)[number];

export function internalLabel(status: InternalStatus, doc: BoardDoc): string {
  return {
    TO_RELEASE: 'A liberar',
    ON_HOLD: 'On hold',
    TODO: 'A fazer',
    PENDING: 'Com pendência',
    DOING: 'Em andamento',
    REVIEW: 'Em revisão',
    TO_SEND: 'Aprovado, a enviar',
    CLIENT: 'Em revisão do cliente',
    DONE: `${BOARD_DOC_LABEL[doc]} finalizado`,
    NOT_APPLICABLE: 'Não se aplica',
  }[status];
}

/** What each status means on the board, for tooltips. */
export const INTERNAL_HELP: Record<InternalStatus, string> = {
  TO_RELEASE: 'No quadro, aguardando liberação (etapa anterior ainda não aprovada)',
  ON_HOLD: 'No quadro, liberado, mas separado para não fazer agora',
  TODO: 'No quadro, liberado e ainda não iniciado',
  PENDING: 'Parado por uma pendência: volta a andar quando ela for resolvida',
  DOING: 'O executor está fazendo (ou corrigindo uma devolução)',
  REVIEW: 'Entregue pelo executor, na nossa revisão interna',
  TO_SEND: 'Aprovado internamente, falta enviar ao cliente',
  CLIENT: 'Enviado ao cliente, aguardando a análise dele',
  DONE: 'Aprovado pelo cliente, ou já concluído antes do Rollup',
  NOT_APPLICABLE: 'Esta etapa não faz parte do fluxo deste site',
};

export const INTERNAL_TONE: Record<InternalStatus, 'neutral' | 'blue' | 'yellow' | 'green' | 'lime'> = {
  TO_RELEASE: 'neutral',
  ON_HOLD: 'neutral',
  TODO: 'neutral',
  PENDING: 'yellow',
  DOING: 'blue',
  REVIEW: 'blue',
  TO_SEND: 'yellow',
  CLIENT: 'yellow',
  DONE: 'green',
  NOT_APPLICABLE: 'neutral',
};

/** "Fazer?" (internal control of ours): do the PMTS (default) or not. */
export type WorkDecision = 'DO' | 'SKIP';

export interface PmoWork {
  decision: WorkDecision;
  /** Who decided last, and when (null: never touched). */
  at: string | null;
  by: string | null;
  /** Entries in the history. */
  notes: number;
}

export type WorkNoteKind = WorkDecision | 'NOTE';

export const WORK_NOTE_LABEL: Record<WorkNoteKind, string> = {
  SKIP: 'Marcado como não fazer',
  DO: 'Voltou para fazer',
  NOTE: 'Anotação',
};

export interface PmoWorkNote {
  id: string;
  kind: WorkNoteKind;
  text: string | null;
  saidBy: string | null;
  saidOn: string | null;
  createdAt: string;
  /** Who registered it. */
  by: string | null;
  files: { id: string; name: string; sizeBytes: number }[];
}

/** Files accepted in the history (same list as the API). */
export const WORK_NOTE_ACCEPT = '.eml,.msg,.pdf,.png,.jpg,.jpeg,.xlsx,.docx,.txt';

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
  nextStep: NextStep | null;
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
  /** In the sheet's SN or AS tab (what its Painel counts); null: imported before this was read. */
  inPanel: boolean | null;
  projectYear: string | null;
  ovbk: string | null;
  surveyVendor: string | null;
  installerVendor: string | null;
  inSheet: boolean;
  changedAt: string;
  /** Ours, not the sheet's: the executive project is in hand (marked while waiting for our Pré-Solução). */
  executiveProject: ExecutiveProject;
  projects: { id: string; name: string }[];
  /** "Fazer?" (ours, not the sheet's). */
  work: PmoWork;
  /** Where its WR, PPI and BOQ are on Rollup's board, in any project (null: no card). */
  internal: Record<BoardDoc, InternalStatus | null>;
  status: PmoStatus | null;
  siteId: string | null;
  changes: string[];
}

/** How we checked the executive project: nobody looked yet, looked and it is missing, in hand. */
export const EXECUTIVE_STATUSES = ['TO_CHECK', 'MISSING', 'HAVE'] as const;
export type ExecutiveStatus = (typeof EXECUTIVE_STATUSES)[number];

export const EXECUTIVE_LABEL: Record<ExecutiveStatus, string> = {
  TO_CHECK: 'A conferir',
  MISSING: 'Pendente',
  HAVE: 'Temos',
};

/** What each mark means, for tooltips and help texts. */
export const EXECUTIVE_HELP: Record<ExecutiveStatus, string> = {
  TO_CHECK: 'Ainda não conferido',
  MISSING: 'Conferido: não existe, cobrar do cliente',
  HAVE: 'Conferido: temos o projeto executivo',
};

export const EXECUTIVE_TONE: Record<ExecutiveStatus, 'neutral' | 'yellow' | 'green'> = {
  TO_CHECK: 'neutral',
  MISSING: 'yellow',
  HAVE: 'green',
};

export interface ExecutiveProject {
  status: ExecutiveStatus;
  /** Who marked it last, and when (null: never touched). */
  at: string | null;
  by: string | null;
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
  totals: { total: number; sn: number; as: number; recent: number; outOfSheet: number; outOfPanel: number };
  /** The sheet Painel's esteira: per stage, sites that went past it and sites stopped in it. */
  esteira: Record<'SN' | 'AS', EsteiraStage[]>;
  status: Record<PmoStatus, number> | null;
  po: Record<PoKey, { ok: number; nok: number; none: number }>;
  months: Bucket[];
  stages: Bucket[];
  nextSteps: Bucket[];
  ufs: Bucket[];
  lights: Bucket[];
  references: Bucket[];
  pmtsTypes: Bucket[];
}

export interface EsteiraStage {
  key: string;
  label: string;
  ok: number;
  nok: number;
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
  /** New sites whose WR (Pré-Solução) the sheet says is already past: brought with it done. */
  solutionDone: number;
  /** New sites whose PPI the sheet says is validated: brought with it done. */
  ppiDone: number;
  newTargets: string[];
  errors: { pmts: string; messages: string[] }[];
}

/** Filters of the PMTS list and numbers. The Painel's slicers take several values each. */
export interface PmoFilters {
  search: string;
  kind: string;
  stage: string;
  poProject: string;
  nextStep: string;
  /** '' all, or one ExecutiveStatus (only among the PMTS waiting for our Pré-Solução). */
  executiveProject: string;
  /** "Fazer?": '' all, 'DO' or 'SKIP'. */
  work: string;
  /** Status interno of each document: '' all, an InternalStatus, or 'none' (not on the board). */
  boardWr: string;
  boardPpi: string;
  boardBoq: string;
  reference: string;
  pmtsType: string;
  light: string;
  /** '' = the Painel's cut (SN and AS tabs); 'all' = the whole BASE. */
  cut: string;
  recent: string;
  inSheet: string;
  slicers: SlicerSelection;
}

export type PmoTextFilter = Exclude<keyof PmoFilters, 'slicers'>;

export const EMPTY_FILTERS: PmoFilters = {
  search: '',
  kind: '',
  stage: '',
  poProject: '',
  nextStep: '',
  executiveProject: '',
  work: '',
  boardWr: '',
  boardPpi: '',
  boardBoq: '',
  reference: '',
  pmtsType: '',
  light: '',
  cut: '',
  recent: '',
  inSheet: '',
  slicers: {},
};

/** Light of the stage → chip tone (always shown with its label). */
export function lightTone(light: string | null): 'red' | 'yellow' | 'green' | 'neutral' {
  const l = (light ?? '').toUpperCase();
  if (l === 'VERMELHO') return 'red';
  if (l === 'AMARELO') return 'yellow';
  if (l === 'VERDE') return 'green';
  return 'neutral';
}

/** "4G_700;10;4G_1800;15" → "4G 700 (10 MHz) · 4G 1800 (15 MHz)"; anything else as it is. */
export function formatBandwidth(value: string): string {
  const parts = value.split(';').map((p) => p.trim());
  if (parts.length < 2 || parts.length % 2) return value;
  const pairs: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (!/^[0-9]+([.,][0-9]+)?$/.test(parts[i + 1])) return value;
    pairs.push(`${parts[i].replace(/_/g, ' ')} (${parts[i + 1]} MHz)`);
  }
  return pairs.join(' · ');
}

/** The filled scope fields of a PMTS, by group (empty groups left out). */
export function scopeGroups(scope: PmoScope): { title: string; items: [string, string][] }[] {
  return SCOPE_GROUPS.map((g) => ({
    title: g.title,
    items: g.fields
      .map(([key, label]): [string, string] => {
        const value = scope[key] ?? '';
        if (key === 'cityBandwidth') return [label, formatBandwidth(value)];
        // "3G:2100|4G:700/2600" → "3G 2100 · 4G 700/2600"
        return [label, key === 'finalTechnologies' ? value.replace(/\|/g, ' · ').replace(/:/g, ' ') : value];
      })
      .filter(([, v]) => v !== ''),
  })).filter((g) => g.items.length > 0);
}
