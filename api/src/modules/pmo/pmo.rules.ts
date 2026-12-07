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

export interface ScopeText {
  kind?: string | null;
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

/** Scope detail written into the project's site: topics split by "; ", only what the sheet has. */
export function scopeDetail(s: ScopeText): string | undefined {
  const installing = [s.technology, s.frequencies].filter(Boolean).join(' · ');
  const final = parseTechBands(s.finalTechnologies);
  const lines: [string, string | undefined][] = [
    ['Intervenção', [s.pmtsType, s.workType, s.category].filter(Boolean).join(' · ') || undefined],
    ['Tecnologias existentes', s.existingTechnologies],
    ['Instalar', installing || undefined],
    ['Tecnologias finais', final.size ? formatTechBands(final) : s.finalTechnologies],
    ['Estrutura', s.structure],
    ['Gabinete', s.cabinet],
    ['Transmissão', s.transport],
    ['Objetivo', [s.objective, s.program].filter(Boolean).join(' · ') || undefined],
  ];
  const text = lines
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ');
  return text ? text.slice(0, 2000) : undefined;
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
