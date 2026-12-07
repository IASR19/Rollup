import type { CellValue } from '@/features/projects/sheet';

/**
 * The PMO spreadsheet (always the same template): one row per PMTS in the BASE sheet, columns found
 * by their header name. Only the columns Rollup uses are read and sent.
 */
export const PMO_SHEET = 'BASE';

/** Header → field. The first column has no header: it says SN or AS. */
const COLUMNS = {
  pmts: 'UID_IDPMTS',
  siteCode: 'UID_UFSIGLA',
  uf: 'PMO_UF',
  region: 'PMO_REGIONAL',
  city: 'IBGE_MUNICIPIO',
  metaMonth: 'REGIONAL_CARIMBO',
  stage: 'EAP_AUTOMATICA',
  reference: 'PMO_REF',
  projectVendor: 'VENDOR_PROJETO',
  technology: 'PMO_TECN_EQUIP',
  frequencies: 'PMO_FREQ_EQUIP',
  intervention: 'PMO_TIPO_INTERV',
  workType: 'PMO_TIPO_OBRA',
  pmtsType: 'PMO_TIPO_PMTS',
  category: 'PMO_CATEGORIA',
  cabinet: 'ENG_TIPO_GABINETE',
  objective: 'MASTEROBRA_OBJ_ENG',
  program: 'PMO_PROJETO',
  structure: 'ENG_ESTRUTURA_TIPO',
  towerOwner: 'RSO_RSA_DETENTORA',
  latitude: 'SCIENCE_LATITUDE',
  longitude: 'SCIENCE_LONGITUDE',
  name: 'SCIENCE_NOME',
  finalTechnologies: 'TECNOLOGIAS_FINAIS',
  transport: 'SOLUCAO_TX_FINAL',
  poEquipment: 'EQUIPAMENTO_STATUS_PO',
  poSurvey: 'VISTORIA_STATUS_PO',
  poProject: 'PROJETO_STATUS_PO',
  poInstaller: 'INSTALADOR_STATUS_PO',
  poIntegrator: 'INTEGRADOR_STATUS_PO',
  light: 'FAROL_ETAPA',
  daysInStage: 'DIAS_ETAPA_ATUAL',
} as const;

type Field = keyof typeof COLUMNS;

/** Without these the sheet is not the PMO template. */
const REQUIRED: Field[] = ['pmts', 'siteCode', 'uf', 'metaMonth', 'stage'];

/** Same limits as the API, so a long cell is cut instead of refusing the whole sheet. */
const MAX: Partial<Record<Field, number>> = {
  pmts: 60,
  siteCode: 40,
  name: 160,
  uf: 2,
  city: 120,
  region: 80,
  towerOwner: 120,
  stage: 60,
  light: 20,
  reference: 60,
  projectVendor: 120,
  intervention: 60,
  workType: 60,
  pmtsType: 60,
  category: 60,
  technology: 60,
  frequencies: 200,
  finalTechnologies: 300,
  structure: 80,
  cabinet: 80,
  transport: 80,
  objective: 120,
  program: 80,
};

const PO_FIELDS: Field[] = ['poEquipment', 'poSurvey', 'poProject', 'poInstaller', 'poIntegrator'];

export type PmoRow = Partial<Record<Field, string | number>> & { pmts: string; kind?: 'SN' | 'AS' };

export interface PmoParseResult {
  rows: PmoRow[];
  /** Lines without a PMTS (ignored). */
  skipped: number;
}

export class PmoSheetError extends Error {}

function text(value: CellValue): string | undefined {
  if (value === null || value === undefined) return undefined;
  const t = String(value).replace(/\s+/g, ' ').trim();
  return t === '' ? undefined : t;
}

/** Excel serial day or a date as text → YYYY-MM. */
export function monthOf(value: CellValue): string | undefined {
  if (typeof value === 'number') {
    if (value < 20000 || value > 80000) return undefined;
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  const t = text(value);
  if (!t) return undefined;
  let m = /^(\d{4})-(\d{2})(?:-\d{2})?/.exec(t);
  if (m) return `${m[1]}-${m[2]}`;
  m = /^\d{1,2}\/(\d{1,2})\/(\d{4})/.exec(t);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
  return undefined;
}

function coordinate(value: CellValue, max: number): number | undefined {
  const n = typeof value === 'number' ? value : Number(text(value)?.replace(',', '.'));
  if (!Number.isFinite(n) || n === 0 || Math.abs(n) > max) return undefined;
  return Math.round(n * 1e6) / 1e6;
}

function kindOf(first: CellValue, intervention: string | undefined): 'SN' | 'AS' | undefined {
  const t = text(first)?.toUpperCase();
  if (t === 'SN' || t === 'AS') return t;
  if (intervention?.includes('SN')) return 'SN';
  if (intervention?.includes('AS')) return 'AS';
  return undefined;
}

/** Reads the BASE matrix (header in the first line). Throws when it is not the PMO template. */
export function parsePmoBase(matrix: CellValue[][]): PmoParseResult {
  const header = (matrix[0] ?? []).map((h) => text(h)?.toUpperCase());
  const index = {} as Record<Field, number>;
  for (const [field, name] of Object.entries(COLUMNS) as [Field, string][]) {
    index[field] = header.indexOf(name);
  }
  const missing = REQUIRED.filter((f) => index[f] < 0).map((f) => COLUMNS[f]);
  if (missing.length)
    throw new PmoSheetError(`A aba ${PMO_SHEET} não tem as colunas ${missing.join(', ')}. Use a planilha do PMO, sem mudar o modelo.`);

  const rows: PmoRow[] = [];
  let skipped = 0;
  for (let r = 1; r < matrix.length; r++) {
    const line = matrix[r] ?? [];
    const cell = (f: Field) => (index[f] >= 0 ? (line[index[f]] ?? null) : null);
    const pmts = text(cell('pmts'));
    if (!pmts) {
      if (line.some((v) => text(v))) skipped++;
      continue;
    }
    const row: PmoRow = { pmts: pmts.slice(0, 60) };
    for (const field of Object.keys(MAX) as Field[]) {
      if (field === 'pmts') continue;
      const value = text(cell(field));
      if (value) row[field] = value.slice(0, MAX[field]);
    }
    if (typeof row.uf === 'string') row.uf = row.uf.toUpperCase();
    if (typeof row.siteCode === 'string') row.siteCode = row.siteCode.toUpperCase();
    for (const field of PO_FIELDS) {
      const value = text(cell(field))?.toUpperCase();
      if (value === 'OK' || value === 'NOK') row[field] = value;
      else delete row[field];
    }
    const meta = monthOf(cell('metaMonth'));
    if (meta) row.metaMonth = meta;
    const lat = coordinate(cell('latitude'), 90);
    const lng = coordinate(cell('longitude'), 180);
    if (lat !== undefined && lng !== undefined) {
      row.latitude = lat;
      row.longitude = lng;
    }
    const days = Number(cell('daysInStage'));
    if (cell('daysInStage') !== null && Number.isInteger(days) && days >= 0 && days <= 100000) row.daysInStage = days;
    const kind = kindOf(line[0] ?? null, typeof row.intervention === 'string' ? row.intervention : undefined);
    if (kind) row.kind = kind;
    rows.push(row);
  }
  if (!rows.length) throw new PmoSheetError(`A aba ${PMO_SHEET} não tem nenhum PMTS.`);
  return { rows, skipped };
}
