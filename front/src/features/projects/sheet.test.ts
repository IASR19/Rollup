import { describe, expect, it } from 'vitest';

import { buildRows, cellToValue, detectHeaderRow, guessMapping, parseCsv } from './sheet';

describe('site import sheet helpers', () => {
  it('converts exceljs cell values', () => {
    expect(cellToValue(new Date(Date.UTC(2026, 2, 5)))).toBe('2026-03-05');
    expect(cellToValue({ richText: [{ text: 'DEM' }, { text: '-1' }] })).toBe('DEM-1');
    expect(cellToValue({ formula: 'A1', result: 42 })).toBe(42);
    expect(cellToValue('   ')).toBeNull();
    expect(cellToValue({ text: 'link', hyperlink: 'http://x' })).toBe('link');
  });

  it('parses CSV with ; and quotes', () => {
    const rows = parseCsv(String.fromCharCode(0xfeff) + 'Código;Sigla;Obs\r\nD-1;S1;"a; b"\r\n\r\nD-2;S2;"diz ""oi"""\n');
    expect(rows).toEqual([
      ['Código', 'Sigla', 'Obs'],
      ['D-1', 'S1', 'a; b'],
      ['D-2', 'S2', 'diz "oi"'],
    ]);
  });

  it('finds the header row and guesses the mapping by name', () => {
    const matrix = [
      ['Planilha de demanda', null, null],
      ['Cód. Cliente', 'Sigla', 'Município', 'UF', 'Lat', 'Meta'],
      ['D-1', 'S1', 'Campinas', 'SP', '-22,9', '03/2026'],
    ];
    const header = detectHeaderRow(matrix);
    expect(header).toBe(1);
    const mapping = guessMapping(matrix[header]);
    expect(mapping).toMatchObject({
      siteCode: 1,
      city: 2,
      uf: 3,
      latitude: 4,
      target: 5,
    });
    expect(mapping.clientCode).toBe(0);
  });

  it('builds API rows with the spreadsheet line and skips empty lines', () => {
    const matrix = [
      ['Código', 'UF'],
      ['D-1', 'SP'],
      [null, null],
      ['D-2', 'rj'],
    ];
    const rows = buildRows(matrix, 0, { clientCode: 0, uf: 1 });
    expect(rows).toEqual([
      { line: 2, clientCode: 'D-1', uf: 'SP' },
      { line: 4, clientCode: 'D-2', uf: 'rj' },
    ]);
  });
});
