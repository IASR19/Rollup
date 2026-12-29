import { formatTechBands, parseInstalled } from '../pmo/pmo.rules';
import { dateLabel, fillBody, fillSubject } from './email-signal.rules';

/**
 * "Reporte diário" to the client (decisions I114, I115): the activities sent to the client
 * and not reported yet, in a short table of its own (never the executor's value or deadline), with the subject, body,
 * recipients and columns of the project's report template.
 */

/** The Pré-Solução is the client's war room (WR). */
export const WAR_ROOM_CODE = 'PRE-SOLUCAO';

export interface ReportRow {
  siteCode: string;
  clientCode: string | null;
  city: string | null;
  uf: string | null;
  /** Target month agreed with the client, YYYY-MM. */
  target: string | null;
  /** Deliverable type code (PRE-SOLUCAO, PPI…). */
  documentCode: string;
  /** SN (new site) / AS (existing site), from the PMO sheet. */
  kind: string | null;
  /** What the work installs or modernizes, from the PMO sheet scope. */
  technologies: string | null;
  /** Day it was sent to the client, YYYY-MM-DD. */
  sentDate: string;
  /** Which time the client receives it: 1 = first send, 2 = after one client return, and so on. */
  sendNumber: number;
}

export interface ReportVars {
  projeto: string;
  /** The day the report is made, YYYY-MM-DD. */
  date: string;
  rows: ReportRow[];
}

/** Columns the report table can show, in the default order (never the executor's value). */
export const REPORT_COLUMNS = [
  { key: 'ACTIVITY', title: 'Atividade' },
  { key: 'SIGLA', title: 'Sigla' },
  { key: 'CLIENT_CODE', title: 'Código do cliente' },
  { key: 'CITY_UF', title: 'Cidade/UF' },
  { key: 'KIND', title: 'Tipo de site' },
  { key: 'TECHNOLOGIES', title: 'Tecnologias' },
  { key: 'META_PLAN', title: 'Meta plan' },
  { key: 'SENT_DATE', title: 'Data real' },
  { key: 'SEND', title: 'Tipo de entrega' },
] as const;
export type ReportColumn = (typeof REPORT_COLUMNS)[number]['key'];
export const REPORT_COLUMN_KEYS: readonly ReportColumn[] = REPORT_COLUMNS.map((c) => c.key);

/** Used while a project has no report template of its own. */
export const DEFAULT_REPORT_TEMPLATE: {
  subject: string;
  body: string;
  columns: ReportColumn[];
} = {
  subject: '[{projeto}] Reporte diário — {quantidade} {atividades} para análise — {data}',
  body: [
    'Prezados,',
    '',
    'Segue o reporte diário do projeto {projeto}.',
    '',
    'Informamos que {enviados} para análise {seguintes} {atividades}:',
    '',
    '{tabela}',
    '',
    '{resumo}',
    '',
    'Pedimos, por gentileza, a análise e o retorno com a aprovação ou os apontamentos {cadasite}, para seguirmos com as próximas etapas.',
    '',
    'Ficamos à disposição para qualquer esclarecimento.',
    '',
    'Atenciosamente,',
  ].join('\n'),
  columns: [...REPORT_COLUMN_KEYS],
};

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const BLANK = '—';

/** The activity as the client calls it: the Pré-Solução is the WR, the others go by their code. */
export function activityLabel(code: string): string {
  return code === WAR_ROOM_CODE ? 'WR' : code;
}

/** As the client reads it: the first delivery, or a revision after the client returned it. */
export const sendLabel = (n: number) => (n > 1 ? 'Entrega de revisão' : 'Primeira entrega');

/** SN → "Site novo", AS → "Ampliação de site"; anything else as the sheet has it. */
const KIND_LABEL: Record<string, [string, string]> = {
  SN: ['Site novo', 'sites novos'],
  AS: ['Ampliação de site', 'ampliações de site'],
};
export function kindLabel(kind: string | null): string | null {
  const k = kind?.trim().toUpperCase();
  return k ? (KIND_LABEL[k]?.[0] ?? k) : null;
}

/** "2027-01" → "jan/27". */
export function metaPlanLabel(ym: string | null): string | null {
  const m = ym ? /^(\d{4})-(\d{2})$/.exec(ym) : null;
  return m ? `${MONTHS[Number(m[2]) - 1]}/${m[1].slice(2)}` : null;
}

/**
 * The technologies of the work: "4G 700/1800 · 5G 3500" when the sheet's technology and
 * frequencies pair up, else the sheet's own text.
 */
export function technologiesFrom(scope: unknown): string | null {
  if (!scope || typeof scope !== 'object') return null;
  const s = scope as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const technology = text(s.technology);
  const frequencies = text(s.frequencies);
  const installed = parseInstalled(technology, frequencies);
  if (installed?.size) return formatTechBands(installed);
  const techs = technology
    ?.split('|')
    .map((t) => t.trim())
    .filter(Boolean)
    .join(' · ');
  return [techs, frequencies].filter(Boolean).join(' — ') || null;
}

function reportCell(r: ReportRow, key: ReportColumn): string {
  const value = {
    ACTIVITY: activityLabel(r.documentCode),
    SIGLA: r.siteCode,
    CLIENT_CODE: r.clientCode,
    CITY_UF: [r.city, r.uf].filter(Boolean).join('/') || null,
    KIND: kindLabel(r.kind),
    TECHNOLOGIES: r.technologies,
    META_PLAN: metaPlanLabel(r.target),
    SENT_DATE: dateLabel(r.sentDate),
    SEND: sendLabel(r.sendNumber),
  }[key];
  return value?.trim() || BLANK;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "war room(s)" when every activity is a WR, else "atividade(s)". */
function noun(rows: ReportRow[], n = rows.length): string {
  const warRooms = rows.length > 0 && rows.every((r) => r.documentCode === WAR_ROOM_CODE);
  return warRooms ? plural(n, 'war room', 'war rooms') : plural(n, 'atividade', 'atividades');
}

/** "Total: 6 war rooms · 5 sites novos · 1 ampliação de site" (activities counted when mixed). */
export function summaryLine(rows: ReportRow[]): string {
  const parts = [noun(rows)];
  const acts = new Map<string, number>();
  for (const r of rows) {
    const a = activityLabel(r.documentCode);
    acts.set(a, (acts.get(a) ?? 0) + 1);
  }
  if (acts.size > 1) parts[0] += ` (${[...acts].map(([a, n]) => `${n} ${a}`).join(', ')})`;
  const kinds = new Map<string, number>();
  for (const r of rows) {
    const k = r.kind?.trim().toUpperCase();
    if (k) kinds.set(k, (kinds.get(k) ?? 0) + 1);
  }
  for (const k of ['SN', 'AS', ...[...kinds.keys()].filter((k) => k !== 'SN' && k !== 'AS')]) {
    const n = kinds.get(k);
    if (!n) continue;
    const label = KIND_LABEL[k];
    parts.push(label ? plural(n, label[0].toLowerCase(), label[1]) : `${n} ${k}`);
  }
  return `Total: ${parts.join(' · ')}`;
}

/** The {fields} of the report, agreeing in gender and number with what was sent. */
export function reportValues(v: ReportVars): Record<string, string> {
  const what = noun(v.rows).replace(/^\d+ /, '');
  const one = v.rows.length === 1;
  const fem = what.startsWith('atividade');
  return {
    projeto: v.projeto,
    data: dateLabel(v.date) ?? v.date,
    quantidade: String(v.rows.length),
    atividades: what,
    enviados: `${one ? 'foi' : 'foram'} ${fem ? 'enviada' : 'enviado'}${one ? '' : 's'}`,
    seguintes: `${one ? (fem ? 'a' : 'o') : fem ? 'as' : 'os'} ${one ? 'seguinte' : 'seguintes'}`,
    cadasite: one ? 'do site' : 'de cada site',
    resumo: summaryLine(v.rows),
  };
}

export interface ReportTemplate {
  subject: string;
  body: string;
  columns: readonly ReportColumn[];
}

export function reportSubject(tpl: ReportTemplate, v: ReportVars): string {
  return fillSubject(tpl.subject, reportValues(v));
}

/** The e-mail body as HTML (inline styles, the styled table) and as plain text. */
export function reportBody(tpl: ReportTemplate, v: ReportVars): { html: string; text: string } {
  const titles = tpl.columns.map((k) => REPORT_COLUMNS.find((c) => c.key === k)!.title);
  const lines = v.rows.map((r) => tpl.columns.map((k) => reportCell(r, k)));
  return fillBody(tpl.body, reportValues(v), { '{tabela}': [titles, lines] });
}

/** reporte-diario-2026-12-13.eml */
export const reportFileName = (date: string) => `reporte-diario-${date}.eml`;
