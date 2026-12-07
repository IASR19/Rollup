/**
 * Spreadsheet helpers for the site import (pure; the workbook is read with exceljs in the browser).
 * The API receives rows already mapped to Rollup fields and does all the validation.
 */

export const IMPORT_FIELDS = [
  {
    key: 'clientCode',
    label: 'Código do cliente',
    required: true,
    aliases: ['codigo do cliente', 'codigo cliente', 'cod cliente', 'codigo demanda', 'id demanda', 'demanda', 'codigo', 'id'],
  },
  {
    key: 'siteCode',
    label: 'Sigla do site',
    required: true,
    aliases: ['sigla', 'sigla do site', 'site', 'site id', 'end id', 'cod site', 'codigo do site'],
  },
  {
    key: 'name',
    label: 'Nome do site',
    aliases: ['nome', 'nome do site', 'descricao'],
  },
  { key: 'uf', label: 'UF', required: true, aliases: ['uf', 'estado'] },
  { key: 'city', label: 'Cidade', aliases: ['cidade', 'municipio'] },
  {
    key: 'region',
    label: 'Região',
    aliases: ['regiao', 'regional', 'cluster'],
  },
  {
    key: 'structureType',
    label: 'Tipo de estrutura',
    aliases: ['tipo de estrutura', 'estrutura', 'tipo', 'greenfield/rooftop'],
  },
  {
    key: 'towerOwner',
    label: 'Detentora',
    aliases: ['detentora', 'towerco', 'proprietario da torre'],
  },
  { key: 'latitude', label: 'Latitude', aliases: ['latitude', 'lat'] },
  {
    key: 'longitude',
    label: 'Longitude',
    aliases: ['longitude', 'long', 'lon', 'lng'],
  },
  { key: 'scope', label: 'Escopo', aliases: ['escopo', 'tipo de escopo'] },
  {
    key: 'scopeDetail',
    label: 'Detalhe do escopo',
    aliases: ['detalhe do escopo', 'detalhe', 'tecnologias', 'tecnologia'],
  },
  {
    key: 'target',
    label: 'Meta (mês)',
    aliases: ['meta', 'mes meta', 'mes', 'target', 'onda'],
  },
  {
    key: 'demandReceivedAt',
    label: 'Data da demanda',
    aliases: ['data da demanda', 'data demanda', 'data de recebimento', 'recebido em', 'data'],
  },
  {
    key: 'notes',
    label: 'Observações',
    aliases: ['observacoes', 'observacao', 'obs', 'comentarios'],
  },
] as const;

export type ImportFieldKey = (typeof IMPORT_FIELDS)[number]['key'];
export type CellValue = string | number | null;
export type Mapping = Partial<Record<ImportFieldKey, number>>;

export function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[_\-.:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const pad = (n: number) => String(n).padStart(2, '0');

/** exceljs cell value → plain value (dates become YYYY-MM-DD). */
export function cellToValue(value: unknown): CellValue {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    // Excel dates have no time zone: exceljs exposes them as UTC midnight.
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>;
    if (Array.isArray(v.richText)) return cellToValue((v.richText as { text: string }[]).map((t) => t.text).join(''));
    if ('result' in v) return cellToValue(v.result);
    if ('text' in v) return cellToValue(v.text);
    if ('error' in v) return null;
  }
  return String(value);
}

/** Minimal CSV parser (quotes, `;` or `,` separator, BOM). */
export function parseCsv(text: string): CellValue[][] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: CellValue[][] = [];
  let row: CellValue[] = [];
  let cell = '';
  let quoted = false;
  const pushCell = () => {
    row.push(cell.trim() === '' ? null : cell);
    cell = '';
  };
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) pushCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      pushCell();
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    pushCell();
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c !== null));
}

/** First row with at least two filled cells is taken as the header. */
export function detectHeaderRow(matrix: CellValue[][]): number {
  const idx = matrix.findIndex((r) => r.filter((c) => c !== null && String(c).trim() !== '').length >= 2);
  return idx < 0 ? 0 : idx;
}

/** Task columns: "<etapa> · Executor", "<etapa> · Situação", "<etapa> · Data planejada". */
export type TaskKind = 'executor' | 'situation' | 'plannedDate';
export const TASK_KIND_LABEL: Record<TaskKind, string> = {
  executor: 'Executor',
  situation: 'Situação',
  plannedDate: 'Data planejada',
};
const TASK_KIND_WORDS: [TaskKind, string[]][] = [
  ['executor', ['executor', 'responsavel']],
  ['situation', ['situacao', 'status', 'fluxo']],
  ['plannedDate', ['data planejada', 'planejado', 'planejada', 'data']],
];
export const SITUATIONS = ['Ativa', 'Já concluída', 'Não se aplica'];

export interface TaskColumn {
  stepId: string;
  stepName: string;
  kind: TaskKind;
  col: number;
}

/** Finds the task columns of the project's pipeline steps by header (name or code of the step). */
export function detectTaskColumns(headers: CellValue[], steps: { id: string; name: string; code: string }[]): TaskColumn[] {
  const prefixes = steps
    .flatMap((s) => [normalizeHeader(s.name), normalizeHeader(s.code)].map((p) => ({ step: s, p })))
    .sort((a, b) => b.p.length - a.p.length);
  const out: TaskColumn[] = [];
  headers.forEach((h, col) => {
    const n = normalizeHeader(h);
    for (const { step, p } of prefixes) {
      if (!p || !n.startsWith(`${p} `)) continue;
      const rest = n
        .slice(p.length)
        .replace(/^[\s·|/]+/, '')
        .trim();
      const kind = TASK_KIND_WORDS.find(([, words]) => words.includes(rest))?.[0];
      if (kind && !out.some((c) => c.stepId === step.id && c.kind === kind)) {
        out.push({ stepId: step.id, stepName: step.name, kind, col });
        break;
      }
    }
  });
  return out;
}

/** Suggests a column for each field by header name (exact alias first, then contains). */
export function guessMapping(headers: CellValue[], skip: Set<number> = new Set()): Mapping {
  const normalized = headers.map(normalizeHeader);
  const used = new Set<number>(skip);
  const mapping: Mapping = {};
  const pick = (key: ImportFieldKey, index: number) => {
    mapping[key] = index;
    used.add(index);
  };
  for (const field of IMPORT_FIELDS) {
    const exact = normalized.findIndex((h, i) => !used.has(i) && (h === normalizeHeader(field.label) || (field.aliases as readonly string[]).includes(h)));
    if (exact >= 0) pick(field.key, exact);
  }
  for (const field of IMPORT_FIELDS) {
    if (mapping[field.key] !== undefined) continue;
    const partial = normalized.findIndex((h, i) => !used.has(i) && h.length > 2 && (field.aliases as readonly string[]).some((a) => a.length > 3 && h.includes(a)));
    if (partial >= 0) pick(field.key, partial);
  }
  return mapping;
}

type ApiRow = Partial<Record<ImportFieldKey, CellValue>> & {
  line: number;
  tasks?: ({ step: string } & Partial<Record<TaskKind, CellValue>>)[];
};

/** Data rows → API rows; `line` is the 1-based spreadsheet line for the error report. */
export function buildRows(matrix: CellValue[][], headerRow: number, mapping: Mapping, firstLine = 1, taskColumns: TaskColumn[] = []) {
  const rows: ApiRow[] = [];
  const has = (v: CellValue | undefined) => v !== null && v !== undefined && String(v).trim() !== '';
  for (let i = headerRow + 1; i < matrix.length; i++) {
    const source = matrix[i];
    const row: ApiRow = { line: firstLine + i };
    let filled = false;
    for (const [key, col] of Object.entries(mapping) as [ImportFieldKey, number][]) {
      const value = source[col] ?? null;
      if (has(value)) filled = true;
      row[key] = value;
    }
    const tasks = new Map<string, { step: string } & Partial<Record<TaskKind, CellValue>>>();
    for (const t of taskColumns) {
      const value = source[t.col] ?? null;
      if (!has(value)) continue;
      filled = true;
      const task = tasks.get(t.stepId) ?? { step: t.stepId };
      task[t.kind] = value;
      tasks.set(t.stepId, task);
    }
    if (tasks.size) row.tasks = [...tasks.values()];
    if (filled) rows.push(row);
  }
  return rows;
}

export const FIELD_LABEL: Record<string, string> = { ...Object.fromEntries(IMPORT_FIELDS.map((f) => [f.key, f.label])), tasks: 'Tarefas' };
