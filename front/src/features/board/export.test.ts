import ExcelJS from 'exceljs';
import { describe, expect, it, vi } from 'vitest';

import type { ActivityCard } from '@/features/activities/types';
import { STATE_LABEL } from '@/features/projects/types';
import { readSpreadsheet } from '@/features/projects/workbook';
import { demoActivity } from '@/features/tour/demo';

import { readDates } from './dates';
import { exportBoard } from './export';
import type { BoardColumnView } from './types';

const files = vi.hoisted(() => ({ blob: null as Blob | null }));
vi.mock('@/shared/export/files', async (original) => ({
  ...(await original<typeof import('@/shared/export/files')>()),
  downloadBlob: (blob: Blob) => {
    files.blob = blob;
  },
}));

/** jsdom's Blob has no arrayBuffer(). */
const bytesOf = (blob: Blob) =>
  new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });

const column = (key: ActivityCard['state']): BoardColumnView => ({
  key,
  custom: false,
  title: STATE_LABEL[key],
  baseState: key,
  canPut: true,
  canTake: true,
  requires: [],
  fields: [],
});

const card = (id: string, state: ActivityCard['state'], partner: ActivityCard['partner'], overdue = false): ActivityCard => ({
  ...demoActivity(),
  id,
  state,
  partner,
  overdue,
  site: { ...demoActivity().site, siteCode: id },
});

describe('board export', () => {
  it('lists the cards in the order of the columns and counts each executor by id', async () => {
    const columns = [column('TODO'), column('IN_PROGRESS')];
    const cards = [
      card('S3', 'IN_PROGRESS', { id: 'p1', name: 'Ana' }, true),
      card('S1', 'TODO', { id: 'p1', name: 'Ana' }),
      // Another executor with the same name: a separate line in the summary.
      card('S2', 'TODO', { id: 'p2', name: 'Ana' }),
      card('S4', 'TODO', null),
      // Not on the board (no column for its step): left out.
      card('S5', 'CLIENT_APPROVED', { id: 'p1', name: 'Ana' }),
    ];
    await exportBoard({ cards, columns, columnOf: (c) => c.state, projectName: 'Projeto X', filters: [], truncated: null });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await bytesOf(files.blob!));
    const [tasks, people] = wb.worksheets;
    const header = 5;
    const codeCol = (tasks.getRow(header).values as string[]).indexOf('Sigla do site');
    const codes = [1, 2, 3, 4].map((i) => tasks.getRow(header + i).getCell(codeCol).value);
    expect(codes).toEqual(['S1', 'S2', 'S4', 'S3']);
    expect(tasks.getRow(header + 5).getCell(codeCol).value).toBeNull();

    expect(people.getRow(header).values).toEqual([undefined, 'Executor', 'Tarefas', 'Atrasadas', 'A fazer', 'Em andamento']);
    const lines = [1, 2, 3].map((i) => (people.getRow(header + i).values as unknown[]).slice(1));
    expect(lines).toEqual([
      ['Ana', 2, 1, 1, 1],
      ['Ana', 1, 0, 1, 0],
      ['Sem executor', 1, 0, 1, 0],
    ]);
  });

  it('comes back through the import: only the edited "Data plan" changes', async () => {
    const cards = [
      { ...card('S1', 'TODO', null), plannedDate: '2027-01-10' },
      { ...card('S2', 'TODO', null), plannedDate: '2027-01-10' },
    ];
    await exportBoard({ cards, columns: [column('TODO')], columnOf: (c) => c.state, projectName: 'P', filters: [], truncated: null });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await bytesOf(files.blob!));
    const ws = wb.worksheets[0];
    const header = ws.getRow(5).values as string[];
    expect(header.slice(1, 6)).toEqual(['Status (coluna do quadro)', 'PMTS (código do cliente)', 'Sigla do site', 'Documento', 'Data plan']);
    ws.getRow(7).getCell(5).value = new Date(Date.UTC(2027, 1, 5));
    const bytes = await wb.xlsx.writeBuffer();
    const file = { name: 'quadro.xlsx', arrayBuffer: () => Promise.resolve(bytes) } as unknown as File;
    const res = readDates(await readSpreadsheet(file), cards);
    expect(res.changes.map((c) => [c.card.id, c.to])).toEqual([['S2', '2027-02-05']]);
    expect(res).toMatchObject({ unchanged: 1, errors: [] });
  });
});
