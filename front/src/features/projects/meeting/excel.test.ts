import { describe, expect, it } from 'vitest';

import { excel } from '@/shared/export/files';
import { buildWorkbook, fileBase } from './excel';
import { buildReport, type MeetingData } from './report';

const pipeline = [{ id: 's1', deliverableTypeId: 'd1', code: 'PRE', name: 'Pré-Solução', position: 1, slaBusinessDays: 5, aiReviewCapable: false }];
const data: MeetingData = {
  today: '2026-04-01',
  sites: [{ id: 'a', siteCode: 'CEAU01', clientCode: 'P-1', name: 'Centro', uf: 'CE', city: 'Fortaleza', targetId: null, pmoStage: null, pmoNextStep: null }],
  activities: [
    {
      siteId: 'a',
      stepId: 's1',
      state: 'IN_PROGRESS',
      hasExecutor: true,
      overdue: false,
      due: '2026-04-03',
      forecast: null,
      deliveredAt: null,
      sentAt: null,
      clientApprovedAt: null,
    },
  ],
};

// jsdom's Blob is read through FileReader.
const readBlob = (blob: Blob) =>
  new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });

describe('meeting spreadsheet', () => {
  it('has one sheet per chosen section, with dates and the week of the year', async () => {
    const report = buildReport(data, pipeline, [], { targetId: '', stepId: '' });
    const blob = await buildWorkbook(report, ['summary', 'hands', 'pmo', 'sites'], { projectName: 'Projeto X', clientName: 'Cliente Y', filterLabel: 'Todas as metas' });
    const ExcelJS = await excel();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await readBlob(blob));
    // "O que falta" has no linked site: no empty sheet.
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Resumo', 'Nas nossas mãos', 'Sites']);
    const hands = wb.getWorksheet('Nas nossas mãos')!;
    expect(hands.getRow(2).getCell(1).value).toBe('Gerado em 01/04/2026 · W14 · Todas as metas');
    expect(hands.getRow(5).values).toEqual(expect.arrayContaining(['CEAU01', 'Pré-Solução', 'Em execução', 'W14', 'Faltam 2 dias']));
    // Dates are real date cells, so Excel sorts and filters them as dates.
    const due = hands.getRow(5).getCell(9);
    expect(due.value).toEqual(new Date(Date.UTC(2026, 3, 3)));
    expect(due.numFmt).toBe('dd/mm/yyyy');
    const summary = wb.getWorksheet('Resumo')!;
    const pct = summary.getRow(8).getCell(2);
    expect([summary.getRow(8).getCell(1).value, pct.value, pct.numFmt]).toEqual(['% concluído', 0, '0%']);
    expect(fileBase('Rollout Norte 2026', report)).toBe('reuniao-rollout-norte-2026-W14-2026-04-01');
  });
});
