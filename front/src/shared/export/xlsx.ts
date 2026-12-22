import { downloadBlob, excel, slug } from './files';
import { formatDateTime } from '@/lib/format';
import { api } from '@/shared/api/client';

/**
 * Generic "export what is on the screen" to .xlsx: every filtered list of the app uses it, so the
 * person can work the rows outside the Rollup. One sheet per list; the first lines say what was
 * exported (title, when and with which filters), then a header row with auto-filter.
 */

export type ExportValue = string | number | boolean | Date | null | undefined;

/**
 * How a value is written:
 * - day: "YYYY-MM-DD" (or an ISO date-time, of which only the day counts) → real date cell;
 * - datetime: ISO date-time → real date-time cell, in São Paulo time;
 * - month: "YYYY-MM" → real date cell shown as mm/yyyy;
 * - money: cents → R$ cell;
 * - percent: 0–1 → percentage cell;
 * - int / number: plain numbers.
 */
export type ExportFormat = 'text' | 'day' | 'datetime' | 'month' | 'money' | 'percent' | 'int' | 'number';

export interface ExportColumn<T> {
  header: string;
  value: (row: T) => ExportValue;
  format?: ExportFormat;
  width?: number;
}

export interface ExportSheet<T> {
  name: string;
  columns: ExportColumn<T>[];
  rows: T[];
}

/** Typed sheet: the columns are checked against the row type. */
export const sheet = <T>(s: ExportSheet<T>): ExportSheet<T> => s;

export interface ExportOptions {
  /** File name without extension; the date is added at the end. */
  fileName: string;
  /** First line of each sheet. */
  title: string;
  /** Filters in effect: [label, value]; empty values are left out. */
  filters?: [string, string | null | undefined][];
  /** Extra note under the filters (e.g. "only the first 3.000 cards"). */
  note?: string;
}

const NUM_FMT: Partial<Record<ExportFormat, string>> = {
  day: 'dd/mm/yyyy',
  datetime: 'dd/mm/yyyy hh:mm',
  month: 'mm/yyyy',
  money: '"R$" #,##0.00',
  percent: '0%',
  int: '#,##0',
};

/** São Paulo is UTC-3 all year (no daylight saving since 2019). */
const SP_OFFSET_MS = 3 * 3600 * 1000;

function toCell(value: ExportValue, format: ExportFormat | undefined): string | number | boolean | Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date || typeof value === 'boolean') return typeof value === 'boolean' ? (value ? 'Sim' : 'Não') : value;
  switch (format) {
    case 'day': {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
      if (!m) return String(value);
      // A full ISO date-time is a moment: its day is the one in São Paulo.
      if (String(value).length > 10) {
        const d = new Date(new Date(String(value)).getTime() - SP_OFFSET_MS);
        return Number.isNaN(d.getTime()) ? String(value) : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      }
      return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    }
    case 'datetime': {
      const d = new Date(String(value));
      // Excel has no time zone: the cell shows the wall clock of São Paulo.
      return Number.isNaN(d.getTime()) ? String(value) : new Date(d.getTime() - SP_OFFSET_MS);
    }
    case 'month': {
      const m = /^(\d{4})-(\d{2})/.exec(String(value));
      return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : String(value);
    }
    case 'money':
      return typeof value === 'number' ? value / 100 : String(value);
    case 'percent':
    case 'int':
    case 'number':
      return typeof value === 'number' ? value : String(value);
    default:
      return typeof value === 'number' ? value : String(value);
  }
}

/** Excel refuses some characters and more than 31 characters in a sheet name. */
const sheetName = (name: string, used: Set<string>) => {
  const base =
    name
      .replace(/[\\/?*[\]:]/g, ' ')
      .slice(0, 31)
      .trim() || 'Planilha';
  let out = base;
  for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base.slice(0, 28)} ${i}`;
  used.add(out.toLowerCase());
  return out;
};

/** Text of the filters in effect, for the sheet and for tests. */
export function filterLine(filters: ExportOptions['filters']): string {
  const active = (filters ?? []).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
  return active.length ? `Filtros: ${active.map(([k, v]) => `${k} = ${v}`).join(' · ')}` : 'Sem filtros (tudo)';
}

/** Builds the workbook (no download): one sheet per list. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function buildExport(sheets: ExportSheet<any>[], options: ExportOptions): Promise<Blob> {
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const used = new Set<string>();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheetName(sheet.name, used));
    ws.addRow([options.title]).font = { bold: true, size: 13 };
    ws.addRow([`Gerado em ${formatDateTime(new Date())} · ${sheet.rows.length} ${sheet.rows.length === 1 ? 'linha' : 'linhas'}`]).font = { color: { argb: 'FF64748B' } };
    ws.addRow([filterLine(options.filters)]).font = { color: { argb: 'FF64748B' } };
    if (options.note) ws.addRow([options.note]).font = { color: { argb: 'FFB45309' } };
    ws.addRow([]);
    const headerRow = ws.rowCount + 1;
    const header = ws.addRow(sheet.columns.map((c) => c.header));
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A43' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
    });
    sheet.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.width ?? Math.min(48, Math.max(12, c.header.length + 4));
      const fmt = c.format && NUM_FMT[c.format];
      if (fmt) col.numFmt = fmt;
    });
    for (const row of sheet.rows) ws.addRow(sheet.columns.map((c) => toCell(c.value(row), c.format)));
    ws.views = [{ state: 'frozen', ySplit: headerRow }];
    if (sheet.rows.length) ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow + sheet.rows.length, column: sheet.columns.length } };
  }
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Builds and downloads "<fileName>-YYYY-MM-DD.xlsx". */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function exportXlsx(sheets: ExportSheet<any>[], options: ExportOptions): Promise<void> {
  const blob = await buildExport(sheets, options);
  const day = new Date(Date.now() - SP_OFFSET_MS).toISOString().slice(0, 10);
  downloadBlob(blob, `${slug(options.fileName) || 'exportacao'}-${day}.xlsx`);
}

/** Largest page the API accepts (PaginationDto). */
const MAX_PAGE = 200;

/**
 * Every row of a paginated list with the same filters as the screen (the screen shows one page;
 * the export takes them all). Pages after the first are fetched a few at a time.
 */
export async function fetchAllPages<T>(path: string, query: Record<string, string | readonly string[]>): Promise<T[]> {
  const rest = { ...query };
  delete rest.page;
  delete rest.pageSize;
  const get = (page: number) => api.get<{ items: T[]; total: number }>(path, { ...rest, page: String(page), pageSize: String(MAX_PAGE) });
  const first = await get(1);
  const pages = Math.ceil(first.total / MAX_PAGE);
  const items = [...first.items];
  for (let start = 2; start <= pages; start += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, pages - start + 1) }, (_, i) => get(start + i)));
    for (const b of batch) items.push(...b.items);
  }
  return items;
}
