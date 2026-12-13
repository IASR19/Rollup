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

export interface EmailTemplate {
  projectId: string;
  custom: boolean;
  subject: string;
  body: string;
  cc: string[];
  columns: EmailColumn[];
  /** The default template ("Restaurar padrão"). */
  defaults: { subject: string; body: string; columns: EmailColumn[] };
}

export interface TemplateProject {
  id: string;
  name: string;
  active: boolean;
  custom: boolean;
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

export const useEmailTemplate = (projectId: string) =>
  useQuery({
    queryKey: ['email-templates', projectId],
    queryFn: () => api.get<EmailTemplate>(`/email-templates/${projectId}`),
    enabled: Boolean(projectId),
  });

export function useSaveEmailTemplate(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: Pick<EmailTemplate, 'subject' | 'body' | 'cc' | 'columns'>) => api.put<EmailTemplate>(`/email-templates/${projectId}`, t),
    onSuccess: (saved) => {
      qc.setQueryData(['email-templates', projectId], saved);
      void qc.invalidateQueries({ queryKey: ['email-templates'], exact: true });
    },
  });
}

/** "Reporte diário" to the client (same shape as the API's client-report preview). */
export interface ClientReportPreview {
  date: string;
  count: number;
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
