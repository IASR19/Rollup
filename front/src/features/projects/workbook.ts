import { type CellValue, cellToValue, FIELD_LABEL, IMPORT_FIELDS, parseCsv, SITUATIONS, TASK_KIND_LABEL, type TaskKind } from './sheet';

/** exceljs is large: loaded only when a spreadsheet is actually read or written. */
export async function excel() {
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

const columnLetter = (n: number) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

const slug = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Rows of the template that get the drop-down lists. */
const TEMPLATE_ROWS = 5000;

/**
 * Template of a project (decision D7: Rollup's own layout). Besides the site fields it has, for
 * each step of the pipeline, the task columns: executor, situation in the flow and planned date,
 * with drop-down lists of the active executors and of the situations.
 */
export async function downloadTemplate(project?: { name: string; pipeline: { id: string; name: string }[]; executors: string[] }) {
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Demanda');
  const steps = project?.pipeline ?? [];
  const kinds: TaskKind[] = ['executor', 'situation', 'plannedDate'];
  const taskColumns = steps.flatMap((st) => kinds.map((k) => ({ step: st, kind: k, header: `${st.name} · ${TASK_KIND_LABEL[k]}` })));
  ws.columns = [
    ...IMPORT_FIELDS.map((f) => ({ header: f.label, key: f.key, width: Math.max(14, f.label.length + 4) })),
    ...taskColumns.map((t, i) => ({ header: t.header, key: `t${i}`, width: Math.max(16, t.header.length + 2) })),
  ];
  styleHeader(ws.getRow(1) as never);
  const example: Record<string, string> = {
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
  };
  taskColumns.forEach((t, i) => {
    const first = t.step.id === steps[0]?.id;
    if (t.kind === 'situation') example[`t${i}`] = first ? 'Já concluída' : 'Ativa';
    if (t.kind === 'executor' && !first) example[`t${i}`] = project?.executors[0] ?? '';
    if (t.kind === 'plannedDate' && !first) example[`t${i}`] = '20/03/2027';
  });
  ws.addRow(example);
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];

  if (taskColumns.length) {
    // Lists live in a hidden sheet: a long list does not fit in the validation formula itself.
    const lists = wb.addWorksheet('Listas', { state: 'veryHidden' });
    lists.getColumn(1).values = ['Executores', ...(project?.executors ?? [])];
    lists.getColumn(2).values = ['Situações', ...SITUATIONS];
    const validations = (ws as unknown as { dataValidations: { add: (range: string, rule: unknown) => void } }).dataValidations;
    taskColumns.forEach((t, i) => {
      const col = columnLetter(IMPORT_FIELDS.length + i + 1);
      const range = `${col}2:${col}${TEMPLATE_ROWS + 1}`;
      if (t.kind === 'executor' && project?.executors.length)
        validations.add(range, {
          type: 'list',
          allowBlank: true,
          formulae: [`Listas!$A$2:$A$${project.executors.length + 1}`],
          showErrorMessage: true,
          errorTitle: 'Executor',
          error: 'Escolha um executor da lista (cadastre novos em Executores).',
        });
      if (t.kind === 'situation')
        validations.add(range, {
          type: 'list',
          allowBlank: true,
          formulae: [`Listas!$B$2:$B$${SITUATIONS.length + 1}`],
          showErrorMessage: true,
          errorTitle: 'Situação',
          error: 'Use Ativa, Já concluída ou Não se aplica.',
        });
    });
  }

  const help = wb.addWorksheet('Instruções');
  help.columns = [{ width: 30 }, { width: 100 }];
  [
    ['Código do cliente', 'Obrigatório. Chave da importação junto com o projeto: reimportar atualiza o site, nunca duplica.'],
    ['Sigla do site', 'Obrigatória para site novo. Usada no nome dos arquivos (SIGLA_DOCUMENTO_REVnn).'],
    ['UF', 'Obrigatória para site novo. Sigla do estado (SP, RJ...).'],
    ['Tipo de estrutura', 'Greenfield ou Rooftop.'],
    ['Latitude / Longitude', 'Graus decimais, com vírgula ou ponto (ex.: -23,5505).'],
    ['Escopo', 'Um dos escopos cadastrados na Rollup (ex.: Site novo, Expansão, Swap).'],
    ['Meta (mês)', 'Mês da meta: 03/2027, mar/2027 ou 2027-03. Metas novas são criadas no projeto.'],
    ['Data da demanda', 'DD/MM/AAAA. Vazia = data da importação.'],
    ...(taskColumns.length
      ? [
          ['Tarefas', 'Cada site ganha uma tarefa por etapa do pipeline. As colunas "<etapa> · ..." preenchem essas tarefas na mesma importação.'],
          ['<etapa> · Executor', 'Nome (da lista) ou e-mail do executor. Vazio = a tarefa fica sem executor, para atribuir depois.'],
          ['<etapa> · Situação', 'Ativa (padrão), Já concluída (feita antes do Rollup) ou Não se aplica. Etapa fora do fluxo não recebe executor.'],
          ['<etapa> · Data planejada', 'DD/MM/AAAA.'],
        ]
      : []),
    ['Célula vazia', 'Ao reimportar, célula vazia mantém o valor atual (do site e da tarefa).'],
  ].forEach((r) => help.addRow(r));
  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    project ? `modelo-${slug(project.name)}.xlsx` : 'modelo-demanda-rollup.xlsx',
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
