import type { AiFindingSeverity, AiFindingView, AiReviewStatus, AiReviewView } from './types';

export const SCOPE_SECTION = 'Escopo da tarefa';

export const STATUS_LABEL: Record<AiReviewStatus, string> = {
  QUEUED: 'Na fila',
  PROCESSING: 'Analisando',
  DONE: 'Concluída',
  FAILED: 'Falhou',
  WAIVED: 'Liberada sem pré-revisão',
};

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** One line for the result: "7 sugestões · 3 importantes · 4 recomendadas". */
export function aiReviewHeadline(v: AiReviewView): string {
  const findings = v.findings ?? [];
  if (!findings.length) return v.autoDelivered ? 'Nenhuma sugestão — documento entregue automaticamente' : 'Nenhuma sugestão';
  const important = findings.filter((f) => f.severity === 'IMPORTANT').length;
  const parts = [plural(findings.length, 'sugestão', 'sugestões')];
  if (important) parts.push(plural(important, 'importante', 'importantes'));
  const recommended = findings.length - important;
  if (recommended) parts.push(plural(recommended, 'recomendada', 'recomendadas'));
  return parts.join(' · ');
}

/** Groups by section keeping the received order; the task scope comes first. */
export function groupFindings(findings: AiFindingView[]): { section: string; items: AiFindingView[] }[] {
  const groups: { section: string; items: AiFindingView[] }[] = [];
  for (const f of findings) {
    const found = groups.find((g) => g.section === f.section);
    if (found) found.items.push(f);
    else groups.push({ section: f.section, items: [f] });
  }
  return [...groups.filter((g) => g.section === SCOPE_SECTION), ...groups.filter((g) => g.section !== SCOPE_SECTION)];
}

export type SeverityFilter = 'ALL' | AiFindingSeverity;

/** How many findings in total and per severity (the summary strip and the filter). */
export function severityCounts(findings: AiFindingView[]): { total: number; important: number; recommended: number } {
  const important = findings.filter((f) => f.severity === 'IMPORTANT').length;
  return { total: findings.length, important, recommended: findings.length - important };
}

/** Whether a finding shows under the severity filter ('ALL' shows everything). */
export function matchesSeverity(f: AiFindingView, filter: SeverityFilter): boolean {
  return filter === 'ALL' || f.severity === filter;
}

/** Running number of a finding on the sheet: 1 → "01" (no cap past 99). */
export function findingNumber(n: number): string {
  return String(n).padStart(2, '0');
}

/** The gate blocks the delivery until the review is done or waived (and, after a recall, still covers the file). */
export function aiReviewBlocksDelivery(a: { required: boolean; status: AiReviewStatus | null; stale?: boolean }): boolean {
  return a.required && ((a.status !== 'DONE' && a.status !== 'WAIVED') || !!a.stale);
}

/** Same text as the API's refusal (api/src/modules/pipeline/pipeline.rules.ts). */
export function aiReviewBlockMessage(status: AiReviewStatus | null, errorCode?: string | null, stale = false): string {
  if (stale) return 'Você trocou o arquivo analisado pela IA depois de resgatar a entrega. Peça a pré-revisão de novo para o arquivo atual.';
  if (status === 'FAILED')
    return errorCode === 'FILE_UNREADABLE'
      ? 'A pré-revisão da IA não conseguiu ler o arquivo. Envie outro arquivo e peça a pré-revisão de novo.'
      : 'A pré-revisão da IA falhou. Aguarde a equipe Rollup liberar a entrega.';
  return 'Antes de entregar, peça a pré-revisão da IA e aguarde o resultado.';
}

/** Report sheets typed one per line: trimmed, no blanks, no repeats (case-insensitive). */
export function parseSheetList(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const name = line.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}
