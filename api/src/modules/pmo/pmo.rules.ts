/**
 * Pure rules of the PMO spreadsheet: technologies on the site and the scope text that goes into the
 * project's site. Real company names never live here: they are data of the sheet.
 */

/** "CE1; CE2 ;" → ["CE1", "CE2"]: the list search takes several terms separated by ";". */
export function searchTerms(search: string | null | undefined): string[] {
  const terms = (search ?? '').split(';').map((t) => t.trim());
  return [...new Set(terms.filter(Boolean))];
}

/** "700", "700I", "2100M" → "700" / "2100"; anything else → null. */
function band(token: string): string | null {
  const m = /^(\d{3,4})[A-Z]?$/i.exec(token.trim());
  return m ? m[1] : null;
}

/** "1.8GHz" → "1800", "700MHz" → "700". */
function bandsInText(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(GHz|MHz)/gi)) {
    const n = Number(m[1].replace(',', '.'));
    out.push(String(Math.round(m[2].toUpperCase() === 'GHZ' ? n * 1000 : n)));
  }
  return out;
}

/** "3G:2100|4G:700/2600|5G:3500" → Map(tech → bands), empty techs dropped, repeats removed. */
export function parseTechBands(value: string | undefined): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!value) return out;
  for (const part of value.split('|')) {
    const [tech, bands] = part.split(':');
    const t = tech?.trim().toUpperCase();
    if (!t) continue;
    const list = (bands ?? '')
      .split('/')
      .map(band)
      .filter((b): b is string => Boolean(b));
    if (list.length) out.set(t, [...new Set([...(out.get(t) ?? []), ...list])]);
  }
  return out;
}

/** Works that add no band to the site (blocking, reconfiguration, adjustment, MIMO on existing bands). */
const NO_NEW_BAND = /bloqueio|reconfigura|adequa|^mimo/i;

/**
 * What the work installs, from the equipment technology ("4G|5G") and its frequencies
 * ("700/1800/2100 + MIMO 1800/2100 | 3500"), paired in order. Free text is read when it is clear:
 * "Ampliação BANDA 1.8GHz" adds 1800; "Bloqueio RF" adds nothing. Null when it cannot be told.
 */
export function parseInstalled(
  technology: string | undefined,
  frequencies: string | undefined,
): Map<string, string[]> | null {
  if (!technology || !frequencies) return null;
  const techs = technology
    .split('|')
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
  if (!techs.length) return null;
  const groups = frequencies.split('|').map((f) => f.split('+')[0].trim());
  const paired = groups.map((g) => g.split('/').map(band));
  if (techs.length === groups.length && paired.every((g) => g.length && g.every(Boolean))) {
    return new Map(techs.map((t, i) => [t, paired[i] as string[]]));
  }
  const named = bandsInText(frequencies);
  if (named.length) return new Map(techs.map((t) => [t, named]));
  if (NO_NEW_BAND.test(frequencies.trim()) && !/amp/i.test(frequencies)) return new Map();
  return null;
}

export function formatTechBands(map: Map<string, string[]>): string {
  return [...map.entries()].map(([t, bands]) => `${t} ${bands.join('/')}`).join(' · ');
}

/**
 * Technologies already on the site = final technologies minus what the work installs. A new site
 * (SN) has none. Undefined when it cannot be told (installation in free text, no final list).
 */
export function existingTechnologies(input: {
  kind?: string | null;
  technology?: string;
  frequencies?: string;
  finalTechnologies?: string;
}): string | undefined {
  if (input.kind === 'SN') return 'Nenhuma (site novo)';
  const final = parseTechBands(input.finalTechnologies);
  if (!final.size) return undefined;
  const installed = parseInstalled(input.technology, input.frequencies);
  if (!installed) return undefined;
  const existing = new Map<string, string[]>();
  for (const [tech, bands] of final) {
    const removed = new Set(installed.get(tech) ?? []);
    const left = bands.filter((b) => !removed.has(b));
    if (left.length) existing.set(tech, left);
  }
  return existing.size ? formatTechBands(existing) : 'Nenhuma';
}

/**
 * Every column of the sheet that says what will be done on the site, grouped as shown on screen.
 * The keys are stored in `pmo_sites.scope`; only filled cells are kept.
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

export const SCOPE_KEYS: ScopeKey[] = SCOPE_GROUPS.flatMap((g) => g.fields.map(([key]) => key));
export const SCOPE_LABEL = Object.fromEntries(
  SCOPE_GROUPS.flatMap((g) => g.fields.map(([key, label]) => [key, label])),
) as Record<ScopeKey, string>;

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

/**
 * Scope detail written into the project's site: every filled field of the sheet ("label: value",
 * split by "; "), final technologies in readable form. Cut at the site's 2,000 characters.
 */
export function scopeDetail(s: PmoScope): string | undefined {
  const parts: string[] = [];
  for (const key of SCOPE_KEYS) {
    let value = s[key];
    if (!value) continue;
    if (key === 'finalTechnologies') {
      const final = parseTechBands(value);
      if (final.size) value = formatTechBands(final);
    }
    if (key === 'cityBandwidth') value = formatBandwidth(value);
    parts.push(`${SCOPE_LABEL[key]}: ${value}`);
  }
  const text = parts.join('; ');
  if (!text) return undefined;
  return text.length > 2000 ? `${text.slice(0, 1999)}…` : text;
}

/**
 * The WR ("war room") of the sheet is the solution step, Rollup's Pré-Solução: "10.WR PENDENTE"
 * means it is still to be made. The stages are numbered in order, so a higher number means the
 * solution was already made (outside Rollup).
 */
export const WR_PENDING_STAGE = 10;

/** "11.WR APROVAÇÃO" → 11; null when the stage has no number. */
export function stageNumber(stage: string | null | undefined): number | null {
  const m = /^\s*(\d{1,3})\s*\./.exec(stage ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * What is left for us (documentation) on a PMTS, in the order of the work. The sheet's validations
 * (WR sent, WR approved, PPI validated) decide; without them, the stage number does.
 */
export const NEXT_STEPS = [
  'ACQUISITION',
  'SURVEY',
  'SOLUTION',
  'SOLUTION_CLIENT',
  'PPI',
  'DONE',
] as const;
export type NextStep = (typeof NEXT_STEPS)[number];

/**
 * The executive project of a PMTS waiting for our Pré-Solução, as we checked it (ours, not the
 * sheet's): nobody looked yet, looked and it does not exist (ask the client for it), or in hand.
 */
/** "Fazer?" of a PMTS (ours): we do it (default) or we will not. */
export const WORK_DECISIONS = ['DO', 'SKIP'] as const;
export type WorkDecision = (typeof WORK_DECISIONS)[number];

/** Entries of the "Fazer?" history: the decision changing, or a note added later. */
export type WorkNoteKind = WorkDecision | 'NOTE';

/** Files of a note: e-mails (.eml, .msg), prints and documents. */
export const PMO_NOTE_EXTENSIONS = [
  'eml',
  'msg',
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'xlsx',
  'docx',
  'txt',
];
export const PMO_NOTE_MAX_BYTES = 50 * 1024 * 1024;
export const PMO_NOTE_MAX_FILES = 10;

export const EXECUTIVE_PROJECT = ['TO_CHECK', 'MISSING', 'HAVE'] as const;
export type ExecutiveProject = (typeof EXECUTIVE_PROJECT)[number];

export function nextStepOf(input: {
  stage?: string | null;
  wrSent?: boolean;
  wrApproved?: boolean;
  ppiDone?: boolean;
}): NextStep | null {
  if (input.ppiDone) return 'DONE';
  if (input.wrApproved) return 'PPI';
  if (input.wrSent) return 'SOLUTION_CLIENT';
  const n = stageNumber(input.stage);
  if (n === null) return null;
  if (n < WR_PENDING_STAGE - 1) return 'ACQUISITION';
  if (n === WR_PENDING_STAGE - 1) return 'SURVEY';
  if (n === WR_PENDING_STAGE) return 'SOLUTION';
  // Past the WR: the validations say the WR was not sent; without them only "11" is known.
  if ([input.wrSent, input.wrApproved, input.ppiDone].some((f) => f !== undefined))
    return 'SOLUTION';
  return n === WR_PENDING_STAGE + 1 ? 'SOLUTION_CLIENT' : null;
}

/** Whether the solution (WR = Pré-Solução) is already made, by the validations or the stage. */
export function solutionPast(step: NextStep | null, stage: string | null | undefined): boolean {
  if (step) return step === 'SOLUTION_CLIENT' || step === 'PPI' || step === 'DONE';
  const n = stageNumber(stage);
  return n !== null && n > WR_PENDING_STAGE;
}

/** Scope fields that name companies: left out of what executors see in a confidential project. */
const COMPANY_FIELDS: ScopeKey[] = ['cabinetOwner', 'cabinetMaker', 'infraSupplier'];

const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Accents dropped one character at a time, so the folded text keeps the same positions. */
const foldKeepingPositions = (v: string) =>
  v
    .split('')
    .map((ch) => {
      const f = fold(ch);
      return f.length === 1 ? f : ch;
    })
    .join('');

/**
 * Scope detail as an executor of a confidential project sees it: the topics that name companies are
 * left out and the client's name is masked wherever it appears (case and accents ignored).
 */
export function confidentialText(text: string | null, clientName: string): string | null {
  if (!text) return text;
  const hidden = COMPANY_FIELDS.map((k) => `${SCOPE_LABEL[k]}: `);
  // A topic runs until the next known label, so a "; " inside a hidden value is dropped with it.
  const known = Object.values(SCOPE_LABEL).map((label) => `${label}: `);
  let skipping = false;
  let out = text
    .split('; ')
    .filter((part) => {
      if (known.some((k) => part.startsWith(k))) skipping = hidden.some((h) => part.startsWith(h));
      return !skipping;
    })
    .join('; ');
  const name = fold(clientName.trim()).replace(/ +/g, ' ').toLowerCase();
  if (name.length >= 2) {
    const folded = foldKeepingPositions(out).toLowerCase();
    // Whole words only: "Aurora" is masked, "Auroranet" is not.
    const wordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
    let result = '';
    let last = 0;
    for (let at = folded.indexOf(name); at >= 0; at = folded.indexOf(name, at + 1)) {
      if (at < last || wordChar(folded[at - 1]) || wordChar(folded[at + name.length])) continue;
      result += out.slice(last, at) + '[cliente]';
      last = at + name.length;
    }
    out = result + out.slice(last);
  }
  return out || null;
}

/** Labels of the fields compared between the pulled snapshot and the current sheet. */
export const PMO_FIELD_LABEL: Record<string, string> = {
  kind: 'Tipo (SN/AS)',
  siteCode: 'Sigla',
  name: 'Nome',
  uf: 'UF',
  city: 'Cidade',
  region: 'Regional',
  towerOwner: 'Detentora',
  latitude: 'Latitude',
  longitude: 'Longitude',
  metaMonth: 'Meta',
  stage: 'Etapa',
  nextStep: 'O que falta',
  reference: 'Onda',
  projectVendor: 'Empresa do projeto',
  poEquipment: 'PO equipamento',
  poSurvey: 'PO vistoria',
  poProject: 'PO projeto',
  poInstaller: 'PO instalação',
  poIntegrator: 'PO integração',
  scope: 'Escopo',
};
