import { type CellValue, cellToValue, FIELD_LABEL, IMPORT_FIELDS, parseCsv } from './sheet';

/** exceljs is large: loaded only when a spreadsheet is actually read or written. */
async function excel() {
  const mod = await import('exceljs');
  return (mod as unknown as { default?: typeof mod }).default ?? mod;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface LoadedSheet {
  name: string;
  matrix: CellValue[][];
}

/** Reads every sheet of an .xlsx/.xlsm (or a .csv) as a matrix of plain values. */
export async function readSpreadsheet(file: File): Promise<LoadedSheet[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const buffer = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buffer);
    // Excel's "CSV" in pt-BR is often Windows-1252.
    if (text.includes(String.fromCharCode(0xfffd))) text = new TextDecoder('windows-1252').decode(buffer);
    return [{ name: file.name, matrix: parseCsv(text) }];
  }
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  return wb.worksheets
    .filter((ws) => ws.state !== 'hidden' && ws.state !== 'veryHidden')
    .map((ws) => {
      const matrix: CellValue[][] = [];
      for (let r = 1; r <= ws.rowCount; r++) {
        const values = ws.getRow(r).values as unknown[];
        const row: CellValue[] = [];
        for (let c = 1; c < values.length; c++) row.push(cellToValue(values[c]));
        matrix.push(row);
      }
      return { name: ws.name, matrix };
    });
}

function styleHeader(row: { font?: unknown; fill?: unknown; eachCell: (cb: (cell: { font: unknown; fill: unknown }) => void) => void }) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF102A43' },
    };
  });
}

/** Rollup's own demand template (no client sample exists — decision D7). */
export async function downloadTemplate() {
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Demanda');
  ws.columns = IMPORT_FIELDS.map((f) => ({
    header: f.label,
    key: f.key,
    width: Math.max(14, f.label.length + 4),
  }));
  styleHeader(ws.getRow(1) as never);
  ws.addRow({
    clientCode: 'DEM-0001',
    siteCode: 'SPXYZ01',
    name: 'Centro Norte',
    uf: 'SP',
    city: 'Campinas',
    region: 'Interior SP',
    structureType: 'Greenfield',
    towerOwner: 'Torres Exemplo',
    latitude: '-22,905600',
    longitude: '-47,060800',
    scope: 'Site novo',
    scopeDetail: '4G e 5G',
    target: '03/2027',
    demandReceivedAt: '05/01/2027',
    notes: 'Linha de exemplo: apague antes de importar',
  });
  const help = wb.addWorksheet('Instruções');
  help.columns = [{ width: 26 }, { width: 90 }];
  [
    ['Código do cliente', 'Obrigatório. Chave da importação junto com o projeto: reimportar atualiza o site, nunca duplica.'],
    ['Sigla do site', 'Obrigatória para site novo. Usada no nome dos arquivos (SIGLA_DOCUMENTO_REVnn).'],
    ['UF', 'Obrigatória para site novo. Sigla do estado (SP, RJ...).'],
    ['Tipo de estrutura', 'Greenfield ou Rooftop.'],
    ['Latitude / Longitude', 'Graus decimais, com vírgula ou ponto (ex.: -23,5505).'],
    ['Escopo', 'Um dos escopos cadastrados na Rollup (ex.: Site novo, Expansão, Swap).'],
    ['Meta (mês)', 'Mês da meta: 03/2027, mar/2027 ou 2027-03. Metas novas são criadas no projeto.'],
    ['Data da demanda', 'DD/MM/AAAA. Vazia = data da importação.'],
    ['Célula vazia', 'Ao reimportar, célula vazia mantém o valor atual do site.'],
  ].forEach((r) => help.addRow(r));
  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'modelo-demanda-rollup.xlsx',
  );
}

export interface ReportRow {
  line: number;
  clientCode: string | null;
  siteCode: string | null;
  errors: { field: string; message: string }[];
}

/** Error report: one line per problem, with the spreadsheet line to fix. */
export async function downloadErrorReport(rows: ReportRow[], filename: string) {
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Erros');
  ws.columns = [
    { header: 'Linha da planilha', key: 'line', width: 18 },
    { header: 'Código do cliente', key: 'clientCode', width: 22 },
    { header: 'Sigla', key: 'siteCode', width: 16 },
    { header: 'Campo', key: 'field', width: 22 },
    { header: 'Problema', key: 'message', width: 80 },
  ];
  styleHeader(ws.getRow(1) as never);
  for (const r of rows)
    for (const e of r.errors)
      ws.addRow({
        line: r.line,
        clientCode: r.clientCode ?? '',
        siteCode: r.siteCode ?? '',
        field: FIELD_LABEL[e.field] ?? e.field,
        message: e.message,
      });
  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename,
  );
}
