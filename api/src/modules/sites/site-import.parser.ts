/**
 * Pure parsing of one spreadsheet row (already mapped to Rollup fields in the browser).
 * Rule for re-imports: an empty cell keeps the current value; it never erases data.
 */

export const UFS = [
  'AC',
  'AL',
  'AM',
  'AP',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
];

/** Fields the import understands, in template order. */
export const IMPORT_FIELDS = [
  'clientCode',
  'siteCode',
  'name',
  'uf',
  'city',
  'region',
  'structureType',
  'towerOwner',
  'latitude',
  'longitude',
  'scope',
  'scopeDetail',
  'target',
  'demandReceivedAt',
  'notes',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export type RawRow = Partial<Record<ImportField, unknown>> & { line?: unknown };

/** Parsed values; a missing key means "keep what is there". */
export interface ParsedSite {
  clientCode: string;
  siteCode?: string;
  name?: string;
  uf?: string;
  city?: string;
  region?: string;
  structureType?: 'GREENFIELD' | 'ROOFTOP';
  towerOwner?: string;
  latitude?: number;
  longitude?: number;
  scopeId?: string;
  scopeDetail?: string;
  /** YYYY-MM; resolved to a target of the project (created when missing). */
  targetMonth?: string;
  demandReceivedAt?: string;
  notes?: string;
}

export interface RowError {
  field: ImportField | 'row' | 'tasks';
  message: string;
}

export interface ParseContext {
  /** normalized scope name → id */
  scopes: Map<string, string>;
}

const LIMITS: Partial<Record<ImportField, number>> = {
  clientCode: 60,
  siteCode: 40,
  name: 160,
  city: 120,
  region: 80,
  towerOwner: 120,
  scopeDetail: 2000,
  notes: 2000,
};

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export function normalizeKey(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Situation of a step in the site's flow, as written in the sheet. */
export function parseSituation(
  value: string,
): 'ACTIVE' | 'PRE_COMPLETED' | 'NOT_APPLICABLE' | null {
  const v = normalizeKey(value).replace(/[.]/g, '');
  if (['ativa', 'ativo', 'no fluxo', 'a fazer', 'pendente', 'em aberto'].includes(v))
    return 'ACTIVE';
  if (['ja concluida', 'ja concluido', 'concluida', 'concluido', 'feita', 'feito'].includes(v))
    return 'PRE_COMPLETED';
  if (['nao se aplica', 'nao aplica', 'n/a', 'na', 'nao'].includes(v)) return 'NOT_APPLICABLE';
  return null;
}

/** One task of the row: a step of the pipeline (id) and what the sheet says about it. */
export interface RawTask {
  step?: unknown;
  executor?: unknown;
  situation?: unknown;
  plannedDate?: unknown;
}

export function cellText(value: unknown): string | undefined {
  return text(value);
}

function text(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') return undefined;
  const t = value.replace(/\s+/g, ' ').trim();
  return t === '' ? undefined : t;
}

function isRealDate(y: number, m: number, d: number) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Accepts YYYY-MM-DD (optionally with time) and DD/MM/YYYY or DD/MM/YY. */
export function parseDate(value: string): string | null {
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(value);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isRealDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(value);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = Number(m[3]);
    if (m[3].length === 2) y += 2000;
    return isRealDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  return null;
}

/** Accepts 2026-03, 03/2026, 3/26, mar/2026, março de 2026, mar-26 and a full date (uses its month). */
export function parseMonth(value: string): string | null {
  const v = normalizeKey(value);
  let m = /^(\d{4})-(\d{1,2})$/.exec(v);
  if (m) return validMonth(Number(m[1]), Number(m[2]));
  m = /^(\d{1,2})[/.-](\d{2}|\d{4})$/.exec(v);
  if (m) return validMonth(year(m[2]), Number(m[1]));
  m = /^([a-z]{3,9})(?:\s*(?:de)?\s*|[/.-])(\d{2}|\d{4})$/.exec(v);
  if (m) {
    const idx = MONTHS.indexOf(m[1].slice(0, 3));
    return idx < 0 ? null : validMonth(year(m[2]), idx + 1);
  }
  const date = parseDate(value.trim());
  return date ? date.slice(0, 7) : null;
}

function year(s: string) {
  return s.length === 2 ? 2000 + Number(s) : Number(s);
}

function validMonth(y: number, mo: number) {
  if (mo < 1 || mo > 12 || y < 2000 || y > 2100) return null;
  return `${y}-${pad(mo)}`;
}

/** pt-BR or en decimal ("-23,550520" / "-23.550520"). */
export function parseCoordinate(value: unknown, max: number): number | null {
  if (typeof value === 'number')
    return Number.isFinite(value) && Math.abs(value) <= max ? round6(value) : null;
  if (typeof value !== 'string') return null;
  const v = value.trim().replace(/\s/g, '');
  if (!/^[-+]?\d{1,3}([.,]\d+)?$/.test(v)) return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && Math.abs(n) <= max ? round6(n) : null;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function parseStructure(value: string): 'GREENFIELD' | 'ROOFTOP' | null {
  const v = normalizeKey(value).replace(/[\s_-]/g, '');
  if (['greenfield', 'gf', 'solo', 'terreno'].includes(v)) return 'GREENFIELD';
  if (
    ['rooftop', 'rt', 'topodeprediocobertura', 'cobertura', 'topodepredio', 'telhado'].includes(v)
  )
    return 'ROOFTOP';
  return null;
}

export function parseRow(
  raw: RawRow,
  ctx: ParseContext,
): { site: ParsedSite | null; partial: Partial<ParsedSite>; errors: RowError[] } {
  const errors: RowError[] = [];
  const out: Partial<ParsedSite> = {};

  for (const field of IMPORT_FIELDS) {
    const rawValue = raw[field];
    if (field === 'latitude' || field === 'longitude') {
      if (rawValue === null || rawValue === undefined || text(rawValue) === undefined) continue;
      const n = parseCoordinate(rawValue, field === 'latitude' ? 90 : 180);
      if (n === null)
        errors.push({
          field,
          message: `${field === 'latitude' ? 'Latitude' : 'Longitude'} inválida (use graus decimais, ex.: -23,5505).`,
        });
      else out[field] = n;
      continue;
    }
    const value = text(rawValue);
    if (value === undefined) continue;
    const limit = LIMITS[field];
    if (limit && value.length > limit) {
      errors.push({ field, message: `Texto longo demais (máximo de ${limit} caracteres).` });
      continue;
    }
    switch (field) {
      case 'clientCode':
        out.clientCode = value;
        break;
      case 'siteCode':
        if (!/^[A-Za-z0-9._-]+$/.test(value))
          errors.push({
            field,
            message: 'Sigla só aceita letras, números, ponto, hífen e sublinhado.',
          });
        else out.siteCode = value.toUpperCase();
        break;
      case 'uf': {
        const uf = value.toUpperCase();
        if (!UFS.includes(uf)) errors.push({ field, message: `UF "${value}" não existe.` });
        else out.uf = uf;
        break;
      }
      case 'structureType': {
        const s = parseStructure(value);
        if (!s)
          errors.push({ field, message: 'Tipo de estrutura deve ser Greenfield ou Rooftop.' });
        else out.structureType = s;
        break;
      }
      case 'scope': {
        const id = ctx.scopes.get(normalizeKey(value));
        if (!id) errors.push({ field, message: `Escopo "${value}" não está cadastrado.` });
        else out.scopeId = id;
        break;
      }
      case 'target': {
        const month = parseMonth(value);
        if (!month)
          errors.push({ field, message: `Meta "${value}" não é um mês válido (ex.: 03/2026).` });
        else out.targetMonth = month;
        break;
      }
      case 'demandReceivedAt': {
        const d = parseDate(value);
        if (!d) errors.push({ field, message: `Data "${value}" inválida (use DD/MM/AAAA).` });
        else out.demandReceivedAt = d;
        break;
      }
      default:
        out[field] = value;
    }
  }

  if (!out.clientCode)
    errors.push({ field: 'clientCode', message: 'Código do cliente é obrigatório.' });
  return { site: errors.length ? null : (out as ParsedSite), partial: out, errors };
}

/** Required fields to create a new site (an update may leave them empty). */
export function missingForCreate(site: Partial<ParsedSite>): RowError[] {
  const errors: RowError[] = [];
  if (!site.siteCode)
    errors.push({ field: 'siteCode', message: 'Sigla do site é obrigatória para um site novo.' });
  if (!site.uf) errors.push({ field: 'uf', message: 'UF é obrigatória para um site novo.' });
  return errors;
}
