import type { Worksheet } from 'exceljs';

import { type CellValue, cellToValue } from '@/features/projects/sheet';
import { excel } from '@/features/projects/workbook';

import { parsePmoBase, PMO_PANEL_SHEETS, PMO_SHEET, PmoSheetError, pmtsOfTab } from './sheet';

function matrixOf(ws: Worksheet): CellValue[][] {
  const matrix: CellValue[][] = [];
  for (let r = 1; r <= ws.rowCount; r++) {
    const values = ws.getRow(r).values as unknown[];
    const row: CellValue[] = [];
    for (let c = 1; c < values.length; c++) row.push(cellToValue(values[c]));
    matrix.push(row);
  }
  return matrix;
}

/**
 * Reads the BASE sheet of the PMO workbook (.xlsx/.xlsm) and maps its rows. The SN and AS tabs
 * (the BASE as the PMO cuts it for its Painel) only say which PMTS the Painel counts.
 */
export async function readPmoWorkbook(file: File) {
  if (!/\.xls[xm]$/i.test(file.name)) throw new PmoSheetError('Envie a planilha do PMO em Excel (.xlsm ou .xlsx).');
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet(PMO_SHEET);
  if (!ws) throw new PmoSheetError(`A planilha não tem a aba ${PMO_SHEET}. Use a planilha do PMO, sem mudar o modelo.`);
  // Without both tabs nothing says what the Painel counts (a missing one would drop a whole kind).
  const tabs = PMO_PANEL_SHEETS.map((name) => wb.getWorksheet(name));
  const panel = tabs.every(Boolean) ? new Set(tabs.flatMap((t) => pmtsOfTab(matrixOf(t!)))) : undefined;
  return parsePmoBase(matrixOf(ws), panel);
}
