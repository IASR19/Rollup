import { centsToDecimal, csvCell, milliToDecimal, toCsv } from './csv';

describe('csv', () => {
  it.each(['=SUM(A1:A2)', '+1+1', '-2+3', '@cmd', '\tx', '\rx'])(
    'neutralizes formula injection in %p',
    (value) => {
      expect(csvCell(value).replace(/^"/, '').startsWith("'")).toBe(true);
    },
  );

  it('keeps plain numbers (including negatives) untouched', () => {
    expect(csvCell('-12,50')).toBe('"-12,50"');
    expect(csvCell('-3')).toBe('-3');
    expect(csvCell(42)).toBe('42');
  });

  it('quotes separators, quotes and newlines', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
  });

  it('renders null/undefined as empty and dates as ISO', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:00.000Z');
  });

  it('builds a BOM-prefixed ; separated document', () => {
    const doc = toCsv(['A', 'B'], [['=1', 2]]);
    expect(doc.startsWith('﻿')).toBe(true);
    expect(doc).toContain("A;B\r\n'=1;2\r\n");
  });

  it('formats cents and milli', () => {
    expect(centsToDecimal(19990)).toBe('199,90');
    expect(centsToDecimal(-5)).toBe('-0,05');
    expect(milliToDecimal(13700)).toBe('13,700');
    expect(milliToDecimal(-1300)).toBe('-1,300');
  });
});
