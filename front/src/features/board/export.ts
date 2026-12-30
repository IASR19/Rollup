import type { ActivityCard } from '@/features/activities/types';
import { revisionLabel, STATE_LABEL } from '@/features/projects/types';
import { formatInt } from '@/lib/format';
import { type ExportColumn, exportXlsx, sheet } from '@/shared/export/xlsx';

import { ID_HEADER, PLAN_HEADER } from './dates';
import type { BoardColumnView } from './types';

interface Row {
  card: ActivityCard;
  /** Key and title of the board column it is in. */
  key: string;
  column: string;
}

const flags = (c: ActivityCard) =>
  [
    c.reworkSource && !['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(c.state) ? (c.reworkSource === 'CLIENT' ? 'Devolvido pelo cliente' : 'Reprovado') : null,
    c.state === 'TODO' && !c.packageReady ? 'Sem pacote' : null,
    c.state === 'IN_PROGRESS' && !c.deliveryReleased ? 'Em paralelo' : null,
    c.state === 'BLOCKED' && c.awaitsClient ? 'Aguarda o cliente' : null,
    c.columnLocked ? 'Travada na coluna' : null,
  ]
    .filter(Boolean)
    .join(', ');

/** Everything a card shows (and what opening it tells), plus who is doing it. */
const CARD_COLUMNS: ExportColumn<Row>[] = [
  { header: 'Status (coluna do quadro)', value: (r) => r.column, width: 24 },
  { header: 'PMTS (código do cliente)', value: (r) => r.card.site.clientCode, width: 24 },
  { header: 'Sigla do site', value: (r) => r.card.site.siteCode, width: 13 },
  { header: 'Documento', value: (r) => r.card.deliverable.name, width: 22 },
  // Read back by "Importar Excel" (dates.ts), with the id in the last column.
  { header: PLAN_HEADER, value: (r) => r.card.plannedDate, format: 'day', width: 13 },
  { header: 'Etapa do fluxo', value: (r) => STATE_LABEL[r.card.state], width: 20 },
  { header: 'Código do documento', value: (r) => r.card.deliverable.code, width: 12 },
  { header: 'Revisão', value: (r) => revisionLabel(r.card.revision), width: 9 },
  { header: 'Executor', value: (r) => r.card.partner?.name ?? 'Sem executor', width: 24 },
  { header: 'Nome do site', value: (r) => r.card.site.name, width: 28 },
  { header: 'Cidade', value: (r) => r.card.site.city, width: 18 },
  { header: 'UF', value: (r) => r.card.site.uf, width: 6 },
  { header: 'Tipo (SN/AS)', value: (r) => r.card.site.kind?.toUpperCase(), width: 8 },
  { header: 'Cobertura', value: (r) => r.card.site.coverage, width: 12 },
  { header: 'Prazo', value: (r) => r.card.dueDate, format: 'day', width: 12 },
  { header: 'Atrasada', value: (r) => r.card.overdue, width: 10 },
  { header: 'Prazo SLA', value: (r) => r.card.slaDueDate, format: 'day', width: 12 },
  { header: 'Data replanejada', value: (r) => r.card.replannedDate, format: 'day', width: 14 },
  { header: 'Previsão', value: (r) => r.card.forecastDate, format: 'day', width: 12 },
  { header: 'Data real (concluída)', value: (r) => r.card.actualDate, format: 'day', width: 14 },
  { header: 'Liberada em', value: (r) => r.card.availableAt, format: 'datetime', width: 17 },
  { header: 'Iniciada em', value: (r) => r.card.startedAt, format: 'datetime', width: 17 },
  { header: 'Última entrega', value: (r) => r.card.lastDeliveredAt, format: 'datetime', width: 17 },
  { header: 'Pacote de entrada pronto', value: (r) => r.card.packageReady, width: 12 },
  { header: 'Arquivo da revisão enviado', value: (r) => r.card.hasSubmission, width: 12 },
  { header: 'Sinais do cartão', value: (r) => flags(r.card), width: 26 },
  { header: 'Aguarda a etapa', value: (r) => r.card.blockedBy, width: 18 },
  { header: 'Pendência', value: (r) => r.card.pendency?.title, width: 30 },
  { header: 'Pendência desde', value: (r) => r.card.pendency?.since, format: 'datetime', width: 17 },
  { header: 'Pendência · volta para', value: (r) => (r.card.pendency ? STATE_LABEL[r.card.pendency.returnsTo] : null), width: 18 },
  { header: 'Prazo se a pendência for resolvida hoje', value: (r) => r.card.pendency?.dueDateIfSolvedToday, format: 'day', width: 16 },
  {
    header: 'Próximas etapas (executor)',
    value: (r) => r.card.nextSteps.map((n) => `${n.name}: ${n.partner?.name ?? 'sem executor'}`).join('; '),
    width: 34,
  },
  { header: 'Projeto', value: (r) => r.card.project.name, width: 20 },
  { header: ID_HEADER, value: (r) => r.card.id, width: 38 },
];

interface ByPartner {
  name: string;
  total: number;
  overdue: number;
  perColumn: Record<string, number>;
}

/**
 * The board as it is on screen (same filters, same columns, in their order): one line per card,
 * and a summary of who has how many cards in each column.
 */
export async function exportBoard({
  cards,
  columns,
  columnOf,
  projectName,
  filters,
  truncated,
}: {
  cards: ActivityCard[];
  columns: BoardColumnView[];
  columnOf: (card: ActivityCard) => string;
  projectName: string;
  filters: [string, string][];
  truncated: { limit: number } | null;
}) {
  const order = new Map(columns.map((c, i) => [c.key, i]));
  const title = new Map(columns.map((c) => [c.key, c.title]));
  // Only cards that are on the board (the steps outside the site's flow are not shown).
  const rows: Row[] = cards
    .map((card) => ({ card, key: columnOf(card) }))
    .filter((r) => order.has(r.key))
    .sort((a, b) => order.get(a.key)! - order.get(b.key)!)
    .map(({ card, key }) => ({ card, key, column: title.get(key)! }));

  // By id: two executors with the same name stay apart.
  const people = new Map<string, ByPartner>();
  for (const r of rows) {
    const id = r.card.partner?.id ?? 'none';
    const name = r.card.partner?.name ?? 'Sem executor';
    const p = people.get(id) ?? { name, total: 0, overdue: 0, perColumn: {} };
    p.total++;
    if (r.card.overdue) p.overdue++;
    p.perColumn[r.key] = (p.perColumn[r.key] ?? 0) + 1;
    people.set(id, p);
  }
  const summary = [...people.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'));

  await exportXlsx(
    [
      sheet({ name: 'Tarefas', columns: CARD_COLUMNS, rows }),
      sheet<ByPartner>({
        name: 'Por executor',
        rows: summary,
        columns: [
          { header: 'Executor', value: (p) => p.name, width: 28 },
          { header: 'Tarefas', value: (p) => p.total, format: 'int', width: 10 },
          { header: 'Atrasadas', value: (p) => p.overdue, format: 'int', width: 11 },
          ...columns.map((c): ExportColumn<ByPartner> => ({ header: c.title, value: (p) => p.perColumn[c.key] ?? 0, format: 'int', width: Math.max(12, c.title.length + 2) })),
        ],
      }),
    ],
    {
      fileName: `quadro-${projectName}`,
      title: `Quadro · ${projectName}`,
      filters,
      note: truncated ? `Atenção: o quadro mostra só os primeiros ${formatInt(truncated.limit)} cartões (por prazo); filtre para exportar o restante.` : undefined,
    },
  );
}
