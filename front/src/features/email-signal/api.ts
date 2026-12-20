import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/shared/api/client';

/** Columns of the demand table, in the default order (same keys as the API). */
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
  { key: 'VALUE', title: 'Valor' },
] as const;

export type EmailColumn = (typeof EMAIL_COLUMNS)[number]['key'];

/** Columns of the daily report to the client, in the default order (same keys as the API). */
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

/** The e-mails a project configures (same keys as the API). */
export type EmailTemplateKind = 'DEMAND' | 'CLIENT_REPORT';

/** Fields filled by the Rollup in the subject and body. */
export const PLACEHOLDERS: { name: string; help: string }[] = [
  { name: '{projeto}', help: 'nome do projeto (o codinome, se confidencial)' },
  { name: '{codinome}', help: 'codinome do projeto' },
  { name: '{documento}', help: 'tipo da tarefa (Pré-Solução, TSSR…)' },
  { name: '{site}', help: 'código do cliente; com vários sites, "3 sites"' },
  { name: '{sigla}', help: 'sigla do site' },
  { name: '{executor}', help: 'nome do executor' },
  { name: '{quantidade}', help: 'número de tarefas' },
  { name: '{valor}', help: 'quanto o executor recebe pela demanda' },
  { name: '{tabela}', help: 'a tabela da demanda (só no corpo)' },
  { name: '{valores}', help: 'a tabela de valores acordados do projeto (só no corpo)' },
];

/** Fields of the daily report to the client. */
export const REPORT_PLACEHOLDERS: { name: string; help: string }[] = [
  { name: '{projeto}', help: 'nome do projeto' },
  { name: '{data}', help: 'dia do reporte (13/12/2026)' },
  { name: '{quantidade}', help: 'número de atividades enviadas' },
  { name: '{atividades}', help: '“war rooms” (ou “atividades”, se houver outros documentos), no singular quando é uma só' },
  { name: '{enviados}', help: '“foram enviados” / “foi enviado” / “foram enviadas”…' },
  { name: '{seguintes}', help: '“os seguintes” / “o seguinte” / “as seguintes”…' },
  { name: '{cadasite}', help: '“de cada site” (ou “do site”, se for um só)' },
  { name: '{resumo}', help: 'linha de total (“Total: 6 war rooms · 5 sites novos · 1 ampliação de site”)' },
  { name: '{tabela}', help: 'a tabela das atividades (só no corpo)' },
];

export interface EmailTemplate {
  projectId: string;
  kind: EmailTemplateKind;
  custom: boolean;
  subject: string;
  body: string;
  /** Recipients (the report to the client; the demand goes to the executor). */
  to: string[];
  cc: string[];
  /** Keys of EMAIL_COLUMNS or REPORT_COLUMNS, by kind. */
  columns: string[];
  /** The default template ("Restaurar padrão"). */
  defaults: { subject: string; body: string; columns: string[] };
}

export interface TemplateProject {
  id: string;
  name: string;
  active: boolean;
  custom: boolean;
  /** The kinds with a template of the project's own. */
  customKinds: EmailTemplateKind[];
}

export interface SignalPreview {
  to: string[];
  cc: string[];
  subject: string;
  html: string;
  count: number;
  executor: string;
  missingRecipient: boolean;
  /** A document of this demand has no value in the project yet ("a definir"). */
  missingPrice: boolean;
}

/** Whose demand: by task, or by site (bulk assign on the site list). */
export interface SignalTarget {
  partnerId: string;
  activityIds?: string[];
  siteIds?: string[];
  projectDeliverableId?: string | null;
}

export const signalQuery = (t: SignalTarget) => ({
  partnerId: t.partnerId,
  activityIds: t.activityIds?.join(','),
  siteIds: t.siteIds?.join(','),
  projectDeliverableId: t.projectDeliverableId ?? undefined,
});

/** "a@x.com; b@x.com\nc@x.com" → ["a@x.com", "b@x.com", "c@x.com"]. */
export const parseEmails = (text: string) => text.split(/[\s,;]+/).filter(Boolean);

export const useTemplateProjects = () => useQuery({ queryKey: ['email-templates'], queryFn: () => api.get<{ items: TemplateProject[] }>('/email-templates') });

export const useEmailTemplate = (projectId: string, kind: EmailTemplateKind) =>
  useQuery({
    queryKey: ['email-templates', projectId, kind],
    queryFn: () => api.get<EmailTemplate>(`/email-templates/${projectId}`, { kind }),
    enabled: Boolean(projectId),
  });

export function useSaveEmailTemplate(projectId: string, kind: EmailTemplateKind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: Pick<EmailTemplate, 'subject' | 'body' | 'to' | 'cc' | 'columns'>) =>
      api.put<EmailTemplate>(`/email-templates/${projectId}?kind=${kind}`, t),
    onSuccess: (saved) => {
      qc.setQueryData(['email-templates', projectId, kind], saved);
      void qc.invalidateQueries({ queryKey: ['email-templates'], exact: true });
      if (kind === 'CLIENT_REPORT') void qc.invalidateQueries({ queryKey: ['client-report', projectId] });
    },
  });
}

/** "Reporte diário" to the client (same shape as the API's client-report preview). */
export interface ClientReportPreview {
  date: string;
  count: number;
  to: string[];
  cc: string[];
  subject: string;
  html: string;
}

export const useClientReport = (projectId: string, date: string, enabled: boolean) =>
  useQuery({
    queryKey: ['client-report', projectId, date],
    queryFn: () => api.get<ClientReportPreview>('/email-signal/client-report/preview', { projectId, date }),
    enabled: enabled && Boolean(projectId),
    staleTime: 0,
  });

export const useSignalPreview = (t: SignalTarget, enabled: boolean) =>
  useQuery({
    queryKey: ['email-signal', signalQuery(t)],
    queryFn: () => api.get<SignalPreview>('/email-signal/preview', signalQuery(t)),
    enabled,
    staleTime: 0,
  });
