import { addCalendarDays } from '../../shared/helpers/business-days';

/**
 * Activity report of the admins (decision I133): what was done in a period (a day or a week),
 * by whom, and what is waiting now. Pure text building; the queries are in the service.
 */

/** One thing done in the period (a delivery taken back and not delivered again is not in here). */
export interface ReportEvent {
  action: string;
  /** Local date (São Paulo), YYYY-MM-DD. */
  day: string;
  partner: string | null;
  site_code: string;
  deliverable: string;
  project: string;
}

/** What needs the admins' attention at the moment the report is sent. */
export interface ReportSnapshot {
  waiting: number;
  overdue: number;
  issues: number;
}

export const REPORT_ACTIONS: { action: string; label: string }[] = [
  { action: 'DELIVER', label: 'entregue(s) para revisão' },
  { action: 'APPROVE', label: 'aprovada(s) pela Rollup' },
  { action: 'REJECT', label: 'reprovada(s) pela Rollup' },
  { action: 'SEND_TO_CLIENT', label: 'enviada(s) ao cliente' },
  { action: 'CLIENT_APPROVE', label: 'aprovada(s) pelo cliente' },
  { action: 'CLIENT_RETURN', label: 'devolvida(s) pelo cliente' },
];

/** At most this many deliveries listed one by one in the daily report. */
export const REPORT_MAX_DELIVERIES = 30;

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
export const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/** Counts by key, biggest first, then by name. */
function countBy<T>(list: T[], key: (item: T) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of list) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
}

/** Title and body of the report, or null when there is nothing to say. `from` = `to` for a day. */
export function buildActivityReport(
  kind: 'DAILY' | 'WEEKLY',
  from: string,
  to: string,
  events: ReportEvent[],
  now: ReportSnapshot,
): { title: string; body: string } | null {
  if (!events.length && !now.waiting && !now.overdue && !now.issues) return null;
  const daily = kind === 'DAILY';
  const delivered = events.filter((e) => e.action === 'DELIVER');
  const sections: string[][] = [];

  const done = REPORT_ACTIONS.map(({ action, label }) => ({
    label,
    n: events.filter((e) => e.action === action).length,
  })).filter((d) => d.n > 0);
  sections.push([
    daily ? `Feito em ${shortDate(from)} (${weekday(from)})` : 'Feito na semana',
    ...(done.length
      ? done.map((d) => `• ${d.n} atividade(s) ${d.label}`)
      : ['• Nenhuma atividade movimentada']),
  ]);

  if (delivered.length) {
    const who = (e: ReportEvent) => e.partner ?? 'Sem executor';
    sections.push([
      'Entregas por executor',
      ...countBy(delivered, who).map(([name, n]) => {
        const docs = countBy(
          delivered.filter((e) => who(e) === name),
          (e) => e.deliverable,
        );
        return `• ${name}: ${n} (${docs.map(([doc, d]) => `${d} ${doc}`).join(', ')})`;
      }),
    ]);
    if (daily) {
      const rest = delivered.length - REPORT_MAX_DELIVERIES;
      sections.push([
        'O que foi entregue',
        ...delivered
          .slice(0, REPORT_MAX_DELIVERIES)
          .map((e) => `• ${e.site_code} · ${e.deliverable} (${e.project}): ${who(e)}`),
        ...(rest > 0 ? [`• e mais ${rest}`] : []),
      ]);
    } else {
      const days: string[] = [];
      for (let d = from; d <= to; d = addCalendarDays(d, 1)) days.push(d);
      sections.push([
        'Entregas por dia',
        ...days
          .map((d) => ({ d, n: delivered.filter((e) => e.day === d).length }))
          .filter(({ n }) => n > 0)
          .map(({ d, n }) => `• ${weekday(d)}, ${shortDate(d)}: ${n}`),
      ]);
    }
  }

  const pending = [
    now.waiting ? `• ${now.waiting} entrega(s) aguardando revisão` : '',
    now.overdue ? `• ${now.overdue} atividade(s) atrasada(s)` : '',
    now.issues ? `• ${now.issues} pendência(s) em aberto` : '',
  ].filter(Boolean);
  if (pending.length) sections.push(['Situação agora', ...pending]);

  return {
    title: daily
      ? `Relatório diário de ${shortDate(from)}`
      : `Relatório semanal de ${shortDate(from)} a ${shortDate(to)}`,
    body: sections.map((s) => s.join('\n')).join('\n\n'),
  };
}
