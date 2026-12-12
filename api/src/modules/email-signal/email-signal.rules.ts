import { randomBytes } from 'crypto';

/** Columns the demand table can show, in the default order (decision I109). */
export const EMAIL_COLUMNS = [
  { key: 'SIGLA', title: 'Sigla' },
  { key: 'CLIENT_CODE', title: 'Código do cliente' },
  { key: 'SITE', title: 'Site' },
  { key: 'CITY_UF', title: 'Cidade/UF' },
  { key: 'TARGET', title: 'Meta' },
  { key: 'DOCUMENT', title: 'Documento' },
  { key: 'SCOPE', title: 'Escopo' },
  { key: 'WORK_TYPE', title: 'Tipo de obra' },
  { key: 'DEADLINE', title: 'Deadline' },
] as const;

export type EmailColumn = (typeof EMAIL_COLUMNS)[number]['key'];
export const EMAIL_COLUMN_KEYS: readonly EmailColumn[] = EMAIL_COLUMNS.map((c) => c.key);

/** Used while a project has no template of its own. */
export const DEFAULT_TEMPLATE: {
  subject: string;
  body: string;
  cc: string[];
  columns: EmailColumn[];
} = {
  subject: '[{projeto}] Demanda de {documento} - Site {site}',
  body: 'Olá, {executor}.\n\nSegue a demanda:\n\n{tabela}\n\nQualquer dúvida, estamos à disposição.',
  cc: [],
  columns: [...EMAIL_COLUMN_KEYS],
};

/** One task of the demand, as the table shows it. */
export interface SignalRow {
  siteCode: string;
  clientCode: string | null;
  siteName: string | null;
  city: string | null;
  uf: string | null;
  /** Delivery month agreed with the client, YYYY-MM. */
  target: string | null;
  document: string;
  scope: string | null;
  workType: string | null;
  /** Effective due date, YYYY-MM-DD. */
  deadline: string | null;
}

export interface SignalVars {
  projeto: string;
  codinome: string;
  executor: string;
  rows: SignalRow[];
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const BLANK = '—';

const monthLabel = (ym: string | null) => {
  const m = ym ? /^(\d{4})-(\d{2})$/.exec(ym) : null;
  return m ? `${MONTHS[Number(m[2]) - 1]}/${m[1]}` : null;
};
const dateLabel = (ymd: string | null) => {
  const m = ymd ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
};
const siteLabel = (r: SignalRow) => r.clientCode || r.siteCode;
/** One label per site (the acronym identifies the site within the project). */
const siteLabels = (rows: SignalRow[]) => [
  ...new Map(rows.map((r) => [r.siteCode, siteLabel(r)])).values(),
];

function cell(r: SignalRow, column: EmailColumn): string {
  const value = {
    SIGLA: r.siteCode,
    CLIENT_CODE: r.clientCode,
    SITE: r.siteName,
    CITY_UF: [r.city, r.uf].filter(Boolean).join('/') || null,
    TARGET: monthLabel(r.target),
    DOCUMENT: r.document,
    SCOPE: r.scope,
    WORK_TYPE: r.workType,
    DEADLINE: dateLabel(r.deadline),
  }[column];
  return value?.trim() || BLANK;
}

/** "A", "A e B", "A, B e C". */
const joinPt = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
const distinct = (items: string[]) => [...new Set(items)];

function values(v: SignalVars): Record<string, string> {
  const sites = siteLabels(v.rows);
  return {
    projeto: v.projeto,
    codinome: v.codinome,
    executor: v.executor,
    documento: joinPt(distinct(v.rows.map((r) => r.document))),
    site: sites.length === 1 ? sites[0] : `${sites.length} sites`,
    sigla: joinPt(distinct(v.rows.map((r) => r.siteCode))),
    quantidade: String(v.rows.length),
  };
}

/** Replaces the known {fields}; an unknown one stays as typed. `wrap` escapes each value. */
function fill(tpl: string, vals: Record<string, string>, wrap: (s: string) => string = (s) => s) {
  return tpl.replace(/\{([a-z]+)\}/g, (all, name: string) =>
    name in vals ? wrap(vals[name]) : all,
  );
}

export function renderSubject(tpl: string, v: SignalVars): string {
  return fill(tpl, values(v)).replace(/[\r\n]+/g, ' ');
}

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Inline styles only: Outlook ignores <style> blocks in many setups. Look of the user's sample.
const TABLE = 'border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt';
const TH =
  'background:#a6a6a6;color:#ffffff;font-weight:bold;text-align:center;border:1px solid #7f7f7f;padding:6px 12px';
const TD = 'text-align:center;border:1px solid #7f7f7f;padding:4px 12px';

function tableHtml(rows: SignalRow[], columns: EmailColumn[]): string {
  const titles = columns.map((k) => EMAIL_COLUMNS.find((c) => c.key === k)!.title);
  const head = titles.map((t) => `<th style="${TH}">${escapeHtml(t)}</th>`).join('');
  const body = rows
    .map((r, i) => {
      const bg = i % 2 === 1 ? ';background:#d9d9d9' : '';
      const tds = columns.map((k) => `<td style="${TD}${bg}">${escapeHtml(cell(r, k))}</td>`);
      return `<tr>${tds.join('')}</tr>`;
    })
    .join('');
  return `<table style="${TABLE}" cellpadding="0" cellspacing="0"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function tableText(rows: SignalRow[], columns: EmailColumn[]): string {
  const titles = columns.map((k) => EMAIL_COLUMNS.find((c) => c.key === k)!.title);
  return [titles, ...rows.map((r) => columns.map((k) => cell(r, k)))]
    .map((line) => line.join(' | '))
    .join('\n');
}

/** The body as HTML (escaped text, line breaks, the styled table) and as plain text. */
export function renderBody(
  tpl: string,
  v: SignalVars,
  columns: EmailColumn[],
): { html: string; text: string } {
  const vals = values(v);
  const parts = tpl.split('{tabela}');
  const html = parts
    .map((p) => escapeHtml(fill(p, vals)).replace(/\r?\n/g, '<br>'))
    .join(tableHtml(v.rows, columns));
  const text = parts.map((p) => fill(p, vals)).join(tableText(v.rows, columns));
  return {
    html: `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${html}</div>`,
    text,
  };
}

/** RFC 2047 encoded words of at most ~45 bytes each, split on character boundaries. */
function encodeHeader(value: string): string {
  const words: string[] = [];
  let chunk = '';
  for (const ch of value) {
    if (Buffer.byteLength(chunk + ch) > 45) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk || !words.length) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join('\r\n ');
}

const base64Lines = (s: string) =>
  (
    Buffer.from(s)
      .toString('base64')
      .match(/.{1,76}/g) ?? []
  ).join('\r\n');
const addressList = (list: string[]) => list.map((a) => a.replace(/[\r\n,;]/g, '')).join(', ');

/**
 * An unsent draft (`X-Unsent: 1`): Outlook opens it ready to send, from the user's own account
 * (no From header), with the HTML body and a plain-text alternative.
 */
export function buildEml(m: {
  to: string[];
  cc: string[];
  subject: string;
  html: string;
  text: string;
}): string {
  const boundary = `=_rollup_${randomBytes(12).toString('hex')}`;
  const headers = [
    'X-Unsent: 1',
    `To: ${addressList(m.to)}`,
    ...(m.cc.length ? [`Cc: ${addressList(m.cc)}`] : []),
    `Subject: ${encodeHeader(m.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const part = (type: string, content: string) =>
    [
      `--${boundary}`,
      `Content-Type: ${type}; charset="utf-8"`,
      'Content-Transfer-Encoding: base64',
      '',
      base64Lines(content),
    ].join('\r\n');
  return [
    ...headers,
    '',
    part('text/plain', m.text),
    part('text/html', `<html><head><meta charset="utf-8"></head><body>${m.html}</body></html>`),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

/** "Tipo de obra" from the PMO sheet scope, else from the flattened scope text of the site. */
export function workTypeFrom(scope: unknown, scopeDetail: string | null): string | null {
  if (scope && typeof scope === 'object') {
    const value = (scope as Record<string, unknown>).workType;
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  const m = scopeDetail ? /Tipo de obra:\s*([^;\n]+)/i.exec(scopeDetail) : null;
  return m ? m[1].trim() || null : null;
}

/** The site's code for one site, "N-sites" for several; only characters any disk accepts. */
export function emlFileName(rows: SignalRow[]): string {
  const sites = siteLabels(rows);
  const base = sites.length === 1 ? sites[0] : `${sites.length}-sites`;
  return `${base.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'demanda'}.eml`;
}
