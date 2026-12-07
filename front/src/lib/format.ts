/**
 * pt-BR formatting and exact parsing. Values travel to the API as integers:
 * money in cents, quantities in milli units (grams for kg; unit × 1000 for units).
 * Parsing works on strings — never through floating point.
 */

export type Unit = 'KG' | 'UNIT';

const TZ = 'America/Sao_Paulo';

function groupThousands(int: string) {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatMoney(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}R$ ${groupThousands(String(Math.floor(abs / 100)))},${String(abs % 100).padStart(2, '0')}`;
}

/** Decimal with fixed places from an integer scaled by 10^places. */
export function formatScaled(value: number, places: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(value));
  const factor = 10 ** places;
  const int = groupThousands(String(Math.floor(abs / factor)));
  return places ? `${sign}${int},${String(abs % factor).padStart(places, '0')}` : `${sign}${int}`;
}

export function formatQty(milli: number | null | undefined, unit: Unit | string | undefined, withUnit = true): string {
  if (milli === null || milli === undefined) return '—';
  if (unit === 'KG') return `${formatScaled(milli, 3)}${withUnit ? ' kg' : ''}`;
  const units = milli / 1000;
  const text = Number.isInteger(units) ? groupThousands(String(units)) : formatScaled(milli, 3);
  return `${text}${withUnit ? ' un' : ''}`;
}

export const unitLabel = (unit: Unit | string | undefined) => (unit === 'KG' ? 'kg' : 'un');

export function formatPercentBasisPoints(bp: number | null | undefined): string {
  if (bp === null || bp === undefined) return '—';
  return `${formatScaled(bp, 2)}%`;
}

/**
 * Parses "1.234,567" / "1234,5" / "1234.5" into an integer scaled by 10^places.
 * Returns null when invalid or when it has more decimals than allowed.
 */
export function parseScaled(input: string, places: number): number | null {
  let text = input
    .trim()
    .replace(/^R\$\s*/i, '')
    .replace(/\s/g, '');
  if (!text) return null;
  const negative = text.startsWith('-');
  if (negative) text = text.slice(1);
  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if ((text.match(/\./g) ?? []).length > 1) {
    text = text.replace(/\./g, '');
  } else if (/^\d{1,3}\.\d{3}$/.test(text)) {
    // "1.500" is a thousands separator for most Brazilian users but a decimal point for others:
    // ambiguous by 1000×, so it is refused and the field asks for a comma ("1,500" or "1500").
    return null;
  }
  if (!/^\d+(\.\d*)?$/.test(text)) return null;
  const [int, frac = ''] = text.split('.');
  if (frac.length > places) return null;
  const scaled = Number(int) * 10 ** places + Number((frac || '0').padEnd(places, '0').slice(0, places) || '0');
  if (!Number.isSafeInteger(scaled)) return null;
  return negative ? -scaled : scaled;
}

export const parseMoney = (input: string) => parseScaled(input, 2);

/** kg → 3 decimals (grams); unit → whole numbers only. */
export function parseQty(input: string, unit: Unit): number | null {
  if (unit === 'KG') return parseScaled(input, 3);
  const n = parseScaled(input, 0);
  return n === null ? null : n * 1000;
}

export function moneyInputValue(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? '' : formatScaled(cents, 2);
}

export function qtyInputValue(milli: number | null | undefined, unit: Unit): string {
  if (milli === null || milli === undefined) return '';
  return unit === 'KG' ? formatScaled(milli, 3) : String(milli / 1000);
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(new Date(value))
    .replace(/\./g, '');
}

export function formatDateShort(value: string | Date | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(value));
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  const date = new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
  return `${date} · ${time}`;
}

/** Today's date in São Paulo as YYYY-MM-DD. */
export function todayLocal(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return parts;
}

export function firstDayOfMonthLocal(): string {
  return `${todayLocal().slice(0, 8)}01`;
}

/** Converts a datetime-local value (São Paulo wall clock) to an ISO UTC string. */
export function localDateTimeToIso(value: string): string | null {
  if (!value) return null;
  return new Date(`${value}:00-03:00`).toISOString();
}

export function isoToLocalDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(new Date(value).getTime() - 3 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
}

export const pad2 = (n: number) => String(n).padStart(2, '0');

export function formatNumbers(numbers: number[]): string {
  const list = [...numbers].sort((a, b) => a - b).map(pad2);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}`;
}

/** Date-only value (YYYY-MM-DD) as DD/MM/AAAA — no time-zone shift. */
export function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** YYYY-MM → "mar/2026" (or "março de 2026" when long). */
export function formatMonth(value: string | null | undefined, long = false): string {
  if (!value) return '—';
  const [y, m] = value.split('-');
  const i = Number(m) - 1;
  return long ? `${MONTHS_LONG[i]} de ${y}` : `${MONTHS_SHORT[i]}/${y}`;
}

export function formatInt(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return new Intl.NumberFormat('pt-BR').format(n);
}

export function plural(n: number, one: string, many: string): string {
  return `${formatInt(n)} ${n === 1 ? one : many}`;
}

const DAY_MS = 86_400_000;
const utcOf = (date: string) => {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** YYYY-MM-DD plus `days` calendar days. */
export function addDays(date: string, days: number): string {
  return dateOf(utcOf(date) + days * DAY_MS);
}

/** Calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcOf(to) - utcOf(from)) / DAY_MS);
}

/** Monday of the week of a YYYY-MM-DD date. */
export function mondayOf(date: string): string {
  const dow = new Date(utcOf(date)).getUTCDay() || 7;
  return addDays(date, 1 - dow);
}

/** ISO-8601 week: weeks start on Monday and week 1 holds the year's first Thursday. */
export function isoWeek(date: string): { year: number; week: number } {
  const thursday = utcOf(addDays(mondayOf(date), 3));
  const year = new Date(thursday).getUTCFullYear();
  return { year, week: Math.floor((thursday - Date.UTC(year, 0, 1)) / DAY_MS / 7) + 1 };
}

/** "W14" (week of the year), or "—" without a date. */
export function weekLabel(date: string | null | undefined): string {
  return date ? `W${pad2(isoWeek(date).week)}` : '—';
}

/** Sortable key of the ISO week, "2026-W14". */
export function weekKey(date: string): string {
  const { year, week } = isoWeek(date);
  return `${year}-W${pad2(week)}`;
}

/** "07/12/2026 · W50" */
export function formatDayWeek(date: string | null | undefined): string {
  return date ? `${formatDay(date)} · ${weekLabel(date)}` : '—';
}
