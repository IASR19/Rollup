/**
 * Calendar math on local dates (YYYY-MM-DD, America/Sao_Paulo wall dates). No time zones involved:
 * dates are treated as plain calendar days.
 */

const DAY_MS = 86_400_000;

function toUtc(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addCalendarDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * DAY_MS);
}

/** Calendar days from `from` to `to` (positive when `to` is later). */
export function calendarDaysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

export function isBusinessDay(date: string, holidays: ReadonlySet<string>): boolean {
  const dow = new Date(toUtc(date)).getUTCDay();
  return dow !== 0 && dow !== 6 && !holidays.has(date);
}

/**
 * The date that is `days` business days after `start` (start itself does not count).
 * addBusinessDays('2026-12-04' /* Fri *\/, 1) → '2026-12-07' (Mon).
 */
export function addBusinessDays(
  start: string,
  days: number,
  holidays: ReadonlySet<string>,
): string {
  let current = start;
  let remaining = days;
  while (remaining > 0) {
    current = addCalendarDays(current, 1);
    if (isBusinessDay(current, holidays)) remaining--;
  }
  return current;
}

/**
 * Business days elapsed from `from` to `to`: counts the business days in (from, to].
 * Same day → 0; Friday → Monday → 1.
 */
export function businessDaysBetween(
  from: string,
  to: string,
  holidays: ReadonlySet<string>,
): number {
  if (to <= from) return 0;
  let count = 0;
  let current = from;
  while (current < to) {
    current = addCalendarDays(current, 1);
    if (isBusinessDay(current, holidays)) count++;
  }
  return count;
}

/** Today's date in São Paulo (YYYY-MM-DD). */
export function todaySaoPaulo(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Local date (São Paulo) of an instant. */
export function localDateOf(instant: Date): string {
  return todaySaoPaulo(instant);
}

/** Monday of the week of `date`. */
export function mondayOf(date: string): string {
  const dow = new Date(toUtc(date)).getUTCDay();
  return addCalendarDays(date, dow === 0 ? -6 : 1 - dow);
}

/** Official national holidays of Brazil (fixed dates + Good Friday) for the given years. */
export function nationalHolidays(years: number[]): { date: string; name: string }[] {
  const fixed: [string, string][] = [
    ['01-01', 'Confraternização Universal'],
    ['04-21', 'Tiradentes'],
    ['05-01', 'Dia do Trabalho'],
    ['09-07', 'Independência do Brasil'],
    ['10-12', 'Nossa Senhora Aparecida'],
    ['11-02', 'Finados'],
    ['11-15', 'Proclamação da República'],
    ['11-20', 'Dia Nacional de Zumbi e da Consciência Negra'],
    ['12-25', 'Natal'],
  ];
  const out: { date: string; name: string }[] = [];
  for (const year of years) {
    for (const [md, name] of fixed) out.push({ date: `${year}-${md}`, name });
    out.push({ date: addCalendarDays(easterSunday(year), -2), name: 'Sexta-feira Santa' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Easter Sunday (Anonymous Gregorian algorithm). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
