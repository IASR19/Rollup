import { EXECUTIVE_LABEL, NEXT_STEP_LABEL } from '@/features/pmo/types';
import { type ExportColumn, exportXlsx, fetchAllPages, sheet } from '@/shared/export/xlsx';

import { type PipelineItem, revisionLabel, type SiteActivity, type SiteRow, STATE_LABEL } from './types';

const SITE_COLUMNS: ExportColumn<SiteRow>[] = [
  { header: 'Sigla', value: (s) => s.siteCode, width: 12 },
  { header: 'Código do cliente', value: (s) => s.clientCode, width: 16 },
  { header: 'Nome', value: (s) => s.name, width: 28 },
  { header: 'Cidade', value: (s) => s.city, width: 18 },
  { header: 'UF', value: (s) => s.uf, width: 6 },
  { header: 'Região', value: (s) => s.region, width: 14 },
  { header: 'Tipo de estrutura', value: (s) => s.structureType, width: 14 },
  { header: 'Detentora', value: (s) => s.towerOwner, width: 16 },
  { header: 'Latitude', value: (s) => s.latitude, format: 'number', width: 12 },
  { header: 'Longitude', value: (s) => s.longitude, format: 'number', width: 12 },
  { header: 'Escopo', value: (s) => s.scope?.name, width: 16 },
  { header: 'Detalhe do escopo', value: (s) => s.scopeDetail, width: 20 },
  { header: 'Meta', value: (s) => s.target?.month, format: 'month', width: 10 },
  { header: 'Etapa', value: (s) => s.stageLabel, width: 22 },
  { header: 'Demanda recebida em', value: (s) => s.demandReceivedAt, format: 'day', width: 14 },
  { header: 'Pacote de entrada pronto em', value: (s) => s.inputPackageReadyAt, format: 'day', width: 16 },
  { header: 'Projeto executivo', value: (s) => (s.pmo ? EXECUTIVE_LABEL[s.pmo.executiveProject.status] : null), width: 16 },
  { header: 'O que falta (PMO)', value: (s) => (s.pmo?.nextStep ? NEXT_STEP_LABEL[s.pmo.nextStep] : null), width: 22 },
  { header: 'Observações', value: (s) => s.notes, width: 30 },
];

const activityOf = (s: SiteRow, step: PipelineItem) => s.activities.find((a) => a.projectDeliverableId === step.id);

interface TaskRow {
  site: SiteRow;
  a: SiteActivity;
}

const TASK_COLUMNS: ExportColumn<TaskRow>[] = [
  { header: 'Sigla', value: (r) => r.site.siteCode, width: 12 },
  { header: 'Código do cliente', value: (r) => r.site.clientCode, width: 16 },
  { header: 'Nome do site', value: (r) => r.site.name, width: 26 },
  { header: 'Cidade', value: (r) => r.site.city, width: 18 },
  { header: 'UF', value: (r) => r.site.uf, width: 6 },
  { header: 'Meta', value: (r) => r.site.target?.month, format: 'month', width: 10 },
  { header: 'Documento', value: (r) => r.a.deliverableName, width: 22 },
  { header: 'Situação', value: (r) => STATE_LABEL[r.a.state], width: 20 },
  { header: 'Revisão', value: (r) => revisionLabel(r.a.revision), width: 9 },
  { header: 'Devolução', value: (r) => (r.a.reworkSource === 'CLIENT' ? 'Devolvido pelo cliente' : r.a.reworkSource === 'INTERNAL' ? 'Reprovado' : null), width: 18 },
  { header: 'Executor', value: (r) => r.a.partner?.name ?? 'Sem executor', width: 24 },
  { header: 'Prazo', value: (r) => r.a.dueDate, format: 'day', width: 12 },
  { header: 'Prazo SLA', value: (r) => r.a.slaDueDate, format: 'day', width: 12 },
  { header: 'Data planejada', value: (r) => r.a.plannedDate, format: 'day', width: 13 },
  { header: 'Data replanejada', value: (r) => r.a.replannedDate, format: 'day', width: 14 },
  { header: 'Previsão', value: (r) => r.a.forecastDate, format: 'day', width: 12 },
  { header: 'Data real', value: (r) => r.a.actualDate, format: 'day', width: 12 },
  { header: 'Entrega liberada', value: (r) => r.a.deliveryReleased, width: 12 },
];

/**
 * The project's sites with the filters of the screen (every page): a sheet with one line per site
 * (each step's situation, executor and deadline side by side) and one with one line per task.
 */
export async function exportSites({
  projectId,
  projectName,
  query,
  pipeline,
  filters,
}: {
  projectId: string;
  projectName: string;
  query: Record<string, string>;
  pipeline: PipelineItem[];
  filters: [string, string][];
}) {
  const rows = await fetchAllPages<SiteRow>('/sites', { ...query, projectId });
  const steps = pipeline.flatMap((step): ExportColumn<SiteRow>[] => [
    { header: `${step.name} · situação`, value: (s) => (activityOf(s, step) ? STATE_LABEL[activityOf(s, step)!.state] : null), width: 20 },
    { header: `${step.name} · executor`, value: (s) => activityOf(s, step)?.partner?.name, width: 22 },
    { header: `${step.name} · prazo`, value: (s) => activityOf(s, step)?.dueDate, format: 'day', width: 13 },
    { header: `${step.name} · data real`, value: (s) => activityOf(s, step)?.actualDate, format: 'day', width: 13 },
  ]);
  const order = new Map(pipeline.map((p, i) => [p.id, i]));
  const tasks: TaskRow[] = rows.flatMap((site) =>
    [...site.activities].sort((a, b) => (order.get(a.projectDeliverableId) ?? 99) - (order.get(b.projectDeliverableId) ?? 99)).map((a) => ({ site, a })),
  );
  await exportXlsx([sheet({ name: 'Sites', columns: [...SITE_COLUMNS, ...steps], rows }), sheet({ name: 'Tarefas', columns: TASK_COLUMNS, rows: tasks })], {
    fileName: `sites-${projectName}`,
    title: `Sites · ${projectName}`,
    filters,
  });
}
