import { describe, expect, it } from 'vitest';

import { formatMoney, formatNumbers, formatQty, parseMoney, parseQty, parseScaled } from './format';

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
});
