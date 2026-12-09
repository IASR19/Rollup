import { describe, expect, it } from 'vitest';

import { excludedCaption, formatBrl, formatUsd, parseUsd, percent, perDoc, pricePerMillion } from './format';

describe('formatUsd', () => {
  it('formats micro-dollars with cents', () => {
    expect(formatUsd(82_400_000)).toBe('US$ 82,40');
    expect(formatUsd(1_234_560_000)).toBe('US$ 1.234,56');
  });
  it('shows four decimals under one cent', () => {
    expect(formatUsd(3_500)).toBe('US$ 0,0035');
  });
  it('shows zero as 0,00', () => {
    expect(formatUsd(0)).toBe('US$ 0,00');
  });
  it('keeps the sign of a negative balance', () => {
    expect(formatUsd(-17_500_000)).toBe('-US$ 17,50');
  });
});

describe('formatBrl', () => {
  it('rounds to whole reais', () => {
    expect(formatBrl(82_400_000, 5.47)).toBe('≈ R$ 451');
  });
  it('is null without a rate', () => {
    expect(formatBrl(82_400_000, null)).toBeNull();
  });
});

describe('parseUsd', () => {
  it('accepts comma and dot decimals', () => {
    expect(parseUsd('82,40')).toBe(82_400_000);
    expect(parseUsd('82.40')).toBe(82_400_000);
  });
  it('accepts a thousands separator and the US$ prefix', () => {
    expect(parseUsd('1.234,5')).toBe(1_234_500_000);
    expect(parseUsd('US$ 10')).toBe(10_000_000);
  });
  it('never reads a group that starts with 0 as thousands', () => {
    expect(parseUsd('0.075')).toBe(75_000);
    expect(parseUsd('0,500')).toBe(500_000);
  });
  it('reads the US form of the Anthropic Console', () => {
    expect(parseUsd('$1,250.00')).toBe(1_250_000_000);
    expect(parseUsd('1,234,567.5')).toBe(1_234_567_500_000);
    expect(parseUsd('$5.00')).toBe(5_000_000);
  });
  it('reads one separator before three digits as thousands in an amount', () => {
    expect(parseUsd('1.250')).toBe(1_250_000_000);
    expect(parseUsd('1,250')).toBe(1_250_000_000);
    expect(parseUsd('1.000')).toBe(1_000_000_000);
  });
  it('reads one separator as the decimal one in a price', () => {
    expect(parseUsd('1.250', { price: true })).toBe(1_250_000);
    expect(parseUsd('0,075', { price: true })).toBe(75_000);
    expect(parseUsd('1.234,5', { price: true })).toBe(1_234_500_000);
  });
  it('rejects malformed groups', () => {
    expect(parseUsd('1.2.3')).toBeNull();
    expect(parseUsd('12,34.5,6')).toBeNull();
    expect(parseUsd('1,2345.00')).toBeNull();
    expect(parseUsd('5.1234567')).toBeNull();
  });
  it('rejects invalid or non-positive text', () => {
    expect(parseUsd('abc')).toBeNull();
    expect(parseUsd('')).toBeNull();
    expect(parseUsd('0')).toBeNull();
    expect(parseUsd('-5')).toBeNull();
  });
});

describe('pricePerMillion', () => {
  it('formats the price per million tokens', () => {
    expect(pricePerMillion(4_000_000)).toBe('4,00');
    expect(pricePerMillion(200_000)).toBe('0,20');
  });
});

describe('excludedCaption', () => {
  it('pluralizes', () => {
    expect(excludedCaption(3, 3)).toBe('3 executores com menos de 3 documentos ficaram de fora.');
  });
  it('uses the singular', () => {
    expect(excludedCaption(1, 3)).toBe('1 executor com menos de 3 documentos ficou de fora.');
  });
  it('is null when nobody was left out', () => {
    expect(excludedCaption(0, 3)).toBeNull();
  });
});

describe('perDoc', () => {
  it('uses one decimal with a comma', () => {
    expect(perDoc(0.2)).toBe('0,2');
    expect(perDoc(1.2345)).toBe('1,2');
    expect(perDoc(0)).toBe('0,0');
  });
});

describe('percent', () => {
  it('rounds a 0..1 ratio to a whole percentage', () => {
    expect(percent(0.58)).toBe('58%');
    expect(percent(0.5849)).toBe('58%');
    expect(percent(1)).toBe('100%');
    expect(percent(0)).toBe('0%');
  });
});
