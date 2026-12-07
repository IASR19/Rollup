/**
 * Pure rules of the PMO spreadsheet: technologies on the site and the scope text that goes into the
 * project's site. Real company names never live here: they are data of the sheet.
 */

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
    parts.push(`${SCOPE_LABEL[key]}: ${value}`);
  }
  const text = parts.join('; ');
  if (!text) return undefined;
  return text.length > 2000 ? `${text.slice(0, 1999)}…` : text;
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
  reference: 'Onda',
  projectVendor: 'Empresa do projeto',
  poEquipment: 'PO equipamento',
  poSurvey: 'PO vistoria',
  poProject: 'PO projeto',
  poInstaller: 'PO instalação',
  poIntegrator: 'PO integração',
  scope: 'Escopo',
};
