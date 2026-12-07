import { describe, expect, it } from 'vitest';

import { addDays, daysBetween, formatDayWeek, formatMoney, formatNumbers, formatQty, isoWeek, mondayOf, parseMoney, parseQty, parseScaled, weekKey, weekLabel } from './format';

describe('format', () => {
  it('formats BRL from cents', () => {
    expect(formatMoney(19990)).toBe('R$ 199,90');
    expect(formatMoney(479760)).toBe('R$ 4.797,60');
    expect(formatMoney(-500)).toBe('-R$ 5,00');
  });

  it('formats quantities by unit', () => {
    expect(formatQty(13700, 'KG')).toBe('13,700 kg');
    expect(formatQty(12000, 'UNIT')).toBe('12 un');
  });

  it('parses Brazilian decimal comma exactly', () => {
    expect(parseQty('15,000', 'KG')).toBe(15000);
    expect(parseQty('1,3', 'KG')).toBe(1300);
    expect(parseQty('0,001', 'KG')).toBe(1);
    expect(parseQty('2', 'UNIT')).toBe(2000);
    expect(parseQty('1,5', 'UNIT')).toBeNull();
    expect(parseMoney('R$ 1.234,56')).toBe(123456);
    expect(parseMoney('199,9')).toBe(19990);
    expect(parseMoney('10.50')).toBe(1050);
    expect(parseScaled('1,2345', 3)).toBeNull();
    expect(parseScaled('abc', 2)).toBeNull();
  });

  it('refuses "1.500" (thousands or decimal?) instead of guessing', () => {
    expect(parseQty('1.500', 'KG')).toBeNull();
    expect(parseMoney('1.500')).toBeNull();
    expect(parseQty('1,500', 'KG')).toBe(1500);
    expect(parseQty('1.5', 'KG')).toBe(1500);
    expect(parseMoney('1.500,00')).toBe(150000);
    expect(parseMoney('1.234.567')).toBe(123456700);
  });

  it('formats chosen numbers', () => {
    expect(formatNumbers([7, 3])).toBe('03 e 07');
    expect(formatNumbers([9])).toBe('09');
  });

  it('week of the year (ISO 8601: Monday start, week 1 holds the first Thursday)', () => {
    expect(weekLabel('2026-04-01')).toBe('W14');
    expect(weekLabel('2026-03-30')).toBe('W14');
    expect(weekLabel('2026-03-29')).toBe('W13');
    expect(weekLabel('2026-12-07')).toBe('W50');
    expect(isoWeek('2026-01-01')).toEqual({ year: 2026, week: 1 });
    expect(isoWeek('2025-12-29')).toEqual({ year: 2026, week: 1 });
    expect(isoWeek('2027-01-01')).toEqual({ year: 2026, week: 53 });
    expect(isoWeek('2027-01-04')).toEqual({ year: 2027, week: 1 });
    expect(weekKey('2027-01-03')).toBe('2026-W53');
    expect(weekLabel(null)).toBe('—');
    expect(formatDayWeek('2026-04-01')).toBe('01/04/2026 · W14');
  });

  it('calendar math on plain dates', () => {
    expect(mondayOf('2026-12-13')).toBe('2026-12-07');
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(daysBetween('2026-12-07', '2026-12-10')).toBe(3);
    expect(daysBetween('2026-12-10', '2026-12-07')).toBe(-3);
  });
});
