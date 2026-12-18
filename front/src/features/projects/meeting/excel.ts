import { formatDayWeek, formatInt } from '@/lib/format';

import { excel } from '../workbook';
import { type MeetingReport, OUR_HANDS, PHASE_LABEL, PHASES } from './report';

/** Sections the person picks in the dialog; each one is an image and/or a sheet. */
export type SectionKey = 'summary' | 'steps' | 'weeks' | 'due' | 'hands' | 'pmo' | 'sites';

export interface ReportContext {
  projectName: string;
  clientName: string;
  filterLabel: string;
}

/** A share (0–1) written as a real percentage cell. */
class Share {
  constructor(readonly value: number) {}
}
type Value = string | number | Date | Share | null;

type Sheet = {
  columns: { header: string; width: number }[];
  rows: Value[][];
};

/** A YYYY-MM-DD as a real date cell (sorts and filters as a date in Excel). */
const day = (date: string | null) => {
  if (!date) return null;
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const share = (value: number) => new Share(value);

const sheetBuilders: Record<SectionKey, { name: string; build: (r: MeetingReport) => Sheet }> = {
  summary: {
    name: 'Resumo',
    build: (r) => ({
      columns: [
        { header: 'Indicador', width: 44 },
        { header: 'Valor', width: 16 },
      ],
      rows: [
        ['Sites', r.siteCount],
        ['Documentos no escopo', r.total],
        ['Concluídos (aprovados pelo cliente ou já concluídos)', r.counts.DONE],
        ['% concluído', share(r.doneShare)],
        ['Com o cliente', r.counts.CLIENT],
        ['Nas nossas mãos', r.ourHands],
        ...OUR_HANDS.map((p): [string, number] => [`   ${PHASE_LABEL[p]}`, r.counts[p]]),
        ['   Sem executor (a fazer)', r.withoutExecutor],
        ['Aguardando liberação (etapa anterior)', r.counts.WAITING],
        ['On hold', r.counts.ON_HOLD],
        ['Em pendência (parados)', r.counts.PENDING],
        ['Atrasados', r.overdue],
        [`Vencem nesta semana (${r.week})`, r.dueThisWeek],
      ],
    }),
  },
  steps: {
    name: 'Por documento',
    build: (r) => ({
      columns: [
        { header: 'Documento', width: 28 },
        { header: 'Total', width: 10 },
        ...PHASES.map((p) => ({ header: PHASE_LABEL[p], width: 16 })),
        { header: '% concluído', width: 13 },
        { header: 'Atrasados', width: 12 },
      ],
      rows: r.steps.map((s) => [s.name, s.total, ...PHASES.map((p) => s.counts[p]), share(s.doneShare), s.overdue]),
    }),
  },
  weeks: {
    name: 'Evolução semanal',
    build: (r) => ({
      columns: [
        { header: 'Semana', width: 10 },
        { header: 'Início (segunda)', width: 16 },
        { header: 'Entregues pelo executor', width: 24 },
        { header: 'Aprovados pelo cliente', width: 24 },
      ],
      rows: r.weeks.map((w) => [w.label, day(w.monday), w.delivered, w.clientApproved]),
    }),
  },
  due: {
    name: 'Prazos por semana',
    build: (r) => ({
      columns: [
        { header: 'Semana do prazo', width: 18 },
        { header: 'Início (segunda)', width: 16 },
        { header: 'Documentos com prazo correndo', width: 30 },
      ],
      rows: r.due.map((d) => [d.label, day(d.monday), d.count]),
    }),
  },
  hands: {
    name: 'Nas nossas mãos',
    build: (r) => ({
      columns: [
        { header: 'Sigla', width: 12 },
        { header: 'Código do cliente', width: 18 },
        { header: 'Site', width: 28 },
        { header: 'Cidade/UF', width: 20 },
        { header: 'Meta', width: 11 },
        { header: 'Documento', width: 20 },
        { header: 'Situação', width: 20 },
        { header: 'Andamento', width: 28 },
        { header: 'Prazo', width: 12 },
        { header: 'Semana do prazo', width: 10 },
        { header: 'Tempo para entregar', width: 20 },
        { header: 'Previsão', width: 12 },
        { header: 'Semana da previsão', width: 10 },
      ],
      rows: r.hands.map((h) => [
        h.siteCode,
        h.clientCode,
        h.siteName,
        h.place,
        h.goal,
        h.step,
        h.phase,
        h.progress,
        day(h.due),
        h.due ? h.dueWeek : '',
        h.deadline,
        day(h.forecast),
        h.forecast ? h.forecastWeek : '',
      ]),
    }),
  },
  pmo: {
    name: 'O que falta (PMO)',
    build: (r) => ({
      columns: [
        { header: 'O que falta para nós', width: 34 },
        { header: 'Sites', width: 10 },
      ],
      rows: r.pmo.map((p) => [p.label, p.count]),
    }),
  },
  sites: {
    name: 'Sites',
    build: (r) => ({
      columns: [
        { header: 'Sigla', width: 12 },
        { header: 'Código do cliente', width: 18 },
        { header: 'Site', width: 28 },
        { header: 'Cidade/UF', width: 20 },
        { header: 'Meta', width: 11 },
        ...r.stepNames.flatMap((n) => [
          { header: `${n} · situação`, width: 26 },
          { header: `${n} · prazo`, width: 13 },
          { header: `${n} · semana`, width: 10 },
          { header: `${n} · tempo para entregar`, width: 20 },
        ]),
        { header: 'Etapa no Painel PMO', width: 24 },
        { header: 'O que falta para nós', width: 26 },
      ],
      rows: r.sites.map((s) => [
        s.siteCode,
        s.clientCode,
        s.siteName,
        s.place,
        s.goal,
        ...s.steps.flatMap((st) => [st.state, day(st.due), st.due ? st.dueWeek : '', st.deadline]),
        s.pmoStage,
        s.pmoNextStep,
      ]),
    }),
  },
};

export const sheetHasRows = (key: SectionKey, r: MeetingReport) => sheetBuilders[key].build(r).rows.length > 0;

/** One .xlsx with a sheet per chosen section; every date also carries its week (Wxx). */
export async function buildWorkbook(report: MeetingReport, sections: SectionKey[], ctx: ReportContext): Promise<Blob> {
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  for (const key of sections) {
    const { name, build } = sheetBuilders[key];
    const sheet = build(report);
    if (!sheet.rows.length) continue;
    const ws = wb.addWorksheet(name);
    ws.addRow([`${ctx.projectName} · ${ctx.clientName}`]).font = { bold: true, size: 13 };
    ws.addRow([`Gerado em ${formatDayWeek(report.today)} · ${ctx.filterLabel}`]).font = { color: { argb: 'FF64748B' } };
    ws.addRow([]);
    const header = ws.addRow(sheet.columns.map((c) => c.header));
    header.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102A43' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
    });
    sheet.columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));
    for (const row of sheet.rows) {
      const added = ws.addRow(row.map((v) => (v instanceof Share ? v.value : v)));
      row.forEach((v, i) => {
        if (v instanceof Date) added.getCell(i + 1).numFmt = 'dd/mm/yyyy';
        else if (v instanceof Share) added.getCell(i + 1).numFmt = '0%';
      });
    }
    ws.views = [{ state: 'frozen', ySplit: 4 }];
    if (sheet.rows.length > 1) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + sheet.rows.length, column: sheet.columns.length } };
  }
  if (!wb.worksheets.length) wb.addWorksheet('Resumo').addRow(['Nada para exportar com os filtros escolhidos.']);
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** "reuniao-projeto-x-W50" (no accents or spaces, safe as a file name). */
export function fileBase(projectName: string, report: MeetingReport) {
  const slug = projectName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `reuniao-${slug || 'projeto'}-${report.week}-${report.today}`;
}

export const totalLabel = (r: MeetingReport) => `${formatInt(r.total)} documentos em ${formatInt(r.siteCount)} sites`;
