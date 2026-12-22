import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/shared/api/client';

import { buildExport, fetchAllPages, filterLine, sheet } from './xlsx';

interface Row {
  code: string;
  day: string | null;
  at: string | null;
  month: string | null;
  cents: number;
  share: number;
  ok: boolean;
}

/** jsdom's Blob has no arrayBuffer(): read it the old way. */
const bytesOf = (blob: Blob) =>
  new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });

async function readBack(blob: Blob) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await bytesOf(blob));
  return wb;
}

describe('Excel export', () => {
  afterEach(() => vi.restoreAllMocks());

  it('describes the filters in effect, leaving out the empty ones', () => {
    expect(filterLine([])).toBe('Sem filtros (tudo)');
    expect(
      filterLine([
        ['Etapa', 'WR'],
        ['Busca', ''],
        ['UF', null],
        ['Fazer?', 'Fazer'],
      ]),
    ).toBe('Filtros: Etapa = WR · Fazer? = Fazer');
  });

  it('writes a header, the filters and typed cells (dates, money, percent, yes/no)', async () => {
    const rows: Row[] = [
      { code: 'CE01', day: '2026-12-07', at: '2026-12-07T13:30:00.000Z', month: '2027-03', cents: 123456, share: 0.25, ok: true },
      { code: 'PE02', day: null, at: null, month: null, cents: 0, share: 1, ok: false },
    ];
    const blob = await buildExport(
      [
        sheet<Row>({
          name: 'Lista: teste/1',
          rows,
          columns: [
            { header: 'Código', value: (r) => r.code },
            { header: 'Dia', value: (r) => r.day, format: 'day' },
            { header: 'Quando', value: (r) => r.at, format: 'datetime' },
            { header: 'Meta', value: (r) => r.month, format: 'month' },
            { header: 'Valor', value: (r) => r.cents, format: 'money' },
            { header: '%', value: (r) => r.share, format: 'percent' },
            { header: 'Ok', value: (r) => r.ok },
          ],
        }),
      ],
      { fileName: 'x', title: 'Título', filters: [['Etapa', 'WR']] },
    );
    const wb = await readBack(blob);
    const ws = wb.worksheets[0];
    // Characters Excel refuses in a sheet name are replaced.
    expect(ws.name).toBe('Lista  teste 1');
    expect(ws.getCell('A1').value).toBe('Título');
    expect(String(ws.getCell('A2').value)).toContain('2 linhas');
    expect(ws.getCell('A3').value).toBe('Filtros: Etapa = WR');
    // Row 4 is blank, row 5 the header, data from row 6.
    expect(ws.getRow(5).values).toEqual([undefined, 'Código', 'Dia', 'Quando', 'Meta', 'Valor', '%', 'Ok']);
    expect(ws.getCell('A6').value).toBe('CE01');
    expect(ws.getCell('B6').value).toEqual(new Date(Date.UTC(2026, 11, 7)));
    expect(ws.getCell('B6').numFmt).toBe('dd/mm/yyyy');
    // 13:30 UTC is 10:30 in São Paulo: the cell shows the local wall clock.
    expect(ws.getCell('C6').value).toEqual(new Date(Date.UTC(2026, 11, 7, 10, 30)));
    expect(ws.getCell('D6').value).toEqual(new Date(Date.UTC(2027, 2, 1)));
    expect(ws.getCell('E6').value).toBe(1234.56);
    expect(ws.getCell('F6').value).toBe(0.25);
    expect(ws.getCell('G6').value).toBe('Sim');
    expect(ws.getCell('B7').value).toBeNull();
    expect(ws.getCell('G7').value).toBe('Não');
    expect(ws.autoFilter).toBeTruthy();
  });

  it('takes the day of a date-time in São Paulo', async () => {
    const blob = await buildExport(
      [sheet<{ at: string }>({ name: 'A', rows: [{ at: '2026-12-08T01:00:00.000Z' }], columns: [{ header: 'Dia', value: (r) => r.at, format: 'day' }] })],
      { fileName: 'x', title: 't' },
    );
    const ws = (await readBack(blob)).worksheets[0];
    // 01:00 UTC on the 8th is still the 7th in São Paulo.
    expect(ws.getCell('A6').value).toEqual(new Date(Date.UTC(2026, 11, 7)));
  });

  it('fetches every page of a paginated list, keeping the filters', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation((async (_path: string, query?: Record<string, unknown>) => {
      const page = Number(query?.page);
      const size = Number(query?.pageSize);
      const total = 450;
      const start = (page - 1) * size;
      return { items: Array.from({ length: Math.max(0, Math.min(size, total - start)) }, (_, i) => start + i), total };
    }) as typeof api.get);
    const rows = await fetchAllPages<number>('/sites', { projectId: 'p1', uf: ['CE', 'PE'], page: '3', pageSize: '50' });
    expect(rows).toHaveLength(450);
    expect(rows[449]).toBe(449);
    expect(get).toHaveBeenCalledTimes(3);
    expect(get).toHaveBeenCalledWith('/sites', { projectId: 'p1', uf: ['CE', 'PE'], page: '1', pageSize: '200' });
  });
});
