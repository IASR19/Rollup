import { describe, expect, it } from 'vitest';

import { buildRows, cellToValue, detectHeaderRow, detectTaskColumns, guessMapping, parseCsv } from './sheet';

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

  it('reads the task columns of the pipeline steps and keeps them out of the site fields', () => {
    const steps = [
      { id: 's1', name: 'Pré-Solução', code: 'PRE-SOLUCAO' },
      { id: 's2', name: 'PPI', code: 'PPI' },
    ];
    const headers = ['Código do cliente', 'Data da demanda', 'Pré-Solução · Situação', 'PPI · Executor', 'PPI · Data planejada', 'PPI - comentário'];
    const tasks = detectTaskColumns(headers, steps);
    expect(tasks.map((t) => [t.stepId, t.kind, t.col])).toEqual([
      ['s1', 'situation', 2],
      ['s2', 'executor', 3],
      ['s2', 'plannedDate', 4],
    ]);
    const mapping = guessMapping(headers, new Set(tasks.map((t) => t.col)));
    expect(mapping).toEqual({ clientCode: 0, demandReceivedAt: 1 });
    const rows = buildRows(
      [headers, ['C-1', null, 'Já concluída', 'Ana', '2027-03-20', 'x'], ['C-2', null, null, null, null, null]],
      0,
      mapping,
      1,
      tasks,
    );
    expect(rows).toEqual([
      {
        line: 2,
        clientCode: 'C-1',
        demandReceivedAt: null,
        tasks: [
          { step: 's1', situation: 'Já concluída' },
          { step: 's2', executor: 'Ana', plannedDate: '2027-03-20' },
        ],
      },
      { line: 3, clientCode: 'C-2', demandReceivedAt: null },
    ]);
  });
});
