import { Box, Button } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { EyeOff, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useAuth } from '@/context/AuthContext';
import { useArea } from '@/context/area';
import { projectKeys, useProjects } from '@/features/projects/queries';
import { type DependencyTrigger, type ProjectDetail, type ProjectSummary, TRIGGER_LABEL } from '@/features/projects/types';
import { formatDay, formatInt } from '@/lib/format';
import { api, ApiError } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, fieldError, SelectInput, TextArea, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { FormGrid, PageHeading, Panel } from '@/shared/ui/Layout';
import { exportXlsx, sheet } from '@/shared/export/xlsx';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';

export interface ProjectForm {
  name: string;
  nickname: string;
  clientName: string;
  vendorName: string;
  startDate: string;
  endDate: string;
  confidential: boolean;
  dependencyTrigger: DependencyTrigger | '';
  notes: string;
  active: boolean;
}

export function projectForm(p?: ProjectSummary | null): ProjectForm {
  return {
    name: p?.name ?? '',
    nickname: p?.nickname ?? '',
    clientName: p?.clientName ?? '',
    vendorName: p?.vendorName ?? '',
    startDate: p?.startDate ?? '',
    endDate: p?.endDate ?? '',
    confidential: p?.confidential ?? false,
    dependencyTrigger: p?.dependencyTrigger ?? 'INTERNAL_APPROVAL',
    notes: p?.notes ?? '',
    active: p?.active ?? true,
  };
}

export function projectBody(form: ProjectForm) {
  return {
    name: form.name,
    nickname: form.nickname,
    clientName: form.clientName,
    vendorName: form.vendorName || null,
    startDate: form.startDate || null,
    endDate: form.endDate || null,
    confidential: form.confidential,
    dependencyTrigger: form.dependencyTrigger,
    notes: form.notes || null,
  };
}

/** Shared project fields (new project dialog and the settings tab). */
export function ProjectFields({ form, set, fe }: { form: ProjectForm; set: <K extends keyof ProjectForm>(k: K, v: ProjectForm[K]) => void; fe?: Record<string, string[]> }) {
  return (
    <>
      <FormGrid>
        <TextInput label="Nome do projeto" value={form.name} onValueChange={(v) => set('name', v)} error={fieldError(fe, 'name')} required />
        <TextInput
          label="Apelido"
          help="É o nome que o executor vê quando o projeto é confidencial."
          value={form.nickname}
          onValueChange={(v) => set('nickname', v)}
          error={fieldError(fe, 'nickname')}
          required
        />
        <TextInput label="Cliente" value={form.clientName} onValueChange={(v) => set('clientName', v)} error={fieldError(fe, 'clientName')} required />
        <TextInput label="Fornecedor (opcional)" value={form.vendorName} onValueChange={(v) => set('vendorName', v)} error={fieldError(fe, 'vendorName')} />
        <TextInput label="Início (opcional)" type="date" value={form.startDate} onValueChange={(v) => set('startDate', v)} error={fieldError(fe, 'startDate')} />
        <TextInput label="Término (opcional)" type="date" value={form.endDate} onValueChange={(v) => set('endDate', v)} error={fieldError(fe, 'endDate')} />
      </FormGrid>
      <SelectInput
        label="O próximo documento do site é liberado após"
        value={form.dependencyTrigger}
        options={Object.entries(TRIGGER_LABEL).map(([value, label]) => ({
          value,
          label,
        }))}
        onValueChange={(v) => set('dependencyTrigger', v as DependencyTrigger)}
        error={fieldError(fe, 'dependencyTrigger')}
      />
      <TextArea label="Observações (opcional)" rows={2} value={form.notes} onValueChange={(v) => set('notes', v)} error={fieldError(fe, 'notes')} />
      <CheckLine checked={form.confidential} onChange={(v) => set('confidential', v)}>
        Projeto confidencial: executores veem só o apelido, nunca o nome nem o cliente
      </CheckLine>
    </>
  );
}

function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState(projectForm());
  const set = <K extends keyof ProjectForm>(k: K, v: ProjectForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const save = useMutation({
    mutationFn: () => api.post<ProjectDetail>('/projects', projectBody(form)),
    onSuccess: async (project) => {
      await qc.invalidateQueries({ queryKey: projectKeys.list });
      await qc.invalidateQueries({ queryKey: ['lookups'] });
      toast(`Projeto criado com o pipeline padrão (${project.pipeline.map((p) => p.name).join(' → ')}). Ajuste na aba Configuração.`);
      navigate(`/admin/projetos/${project.id}/configuracao`);
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  return (
    <FormDialog
      title="Novo projeto"
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.isError && !fe ? save.error : null}
      submitLabel="Criar projeto"
      submitDisabled={!form.name || !form.nickname || !form.clientName}
    >
      <ProjectFields form={form} set={set} fe={fe} />
    </FormDialog>
  );
}

function exportProjects(rows: ProjectSummary[]) {
  return exportXlsx(
    [
      sheet({
        name: 'Projetos',
        rows,
        columns: [
          { header: 'Projeto', value: (p) => p.name, width: 28 },
          { header: 'Apelido (visto pelos executores)', value: (p) => p.nickname, width: 24 },
          { header: 'Confidencial', value: (p) => p.confidential, width: 12 },
          { header: 'Cliente', value: (p) => p.clientName, width: 22 },
          { header: 'Vendor', value: (p) => p.vendorName, width: 18 },
          { header: 'Início', value: (p) => p.startDate, format: 'day', width: 12 },
          { header: 'Fim', value: (p) => p.endDate, format: 'day', width: 12 },
          { header: 'Sites', value: (p) => p.siteCount, format: 'int', width: 10 },
          { header: 'Situação', value: (p) => (p.active ? 'Ativo' : 'Encerrado'), width: 11 },
          { header: 'Observações', value: (p) => p.notes, width: 30 },
          { header: 'Criado em', value: (p) => p.createdAt, format: 'datetime', width: 17 },
        ],
      }),
    ],
    { fileName: 'projetos', title: 'Projetos' },
  );
}

export default function ProjectsPage() {
  const projects = useProjects();
  const navigate = useNavigate();
  const { base, canEdit } = useArea();
  const { user } = useAuth();
  // Only the superadmin creates projects; the other admins edit the existing ones.
  const canCreate = canEdit && !!user?.superAdmin;
  const [creating, setCreating] = useState(false);

  const columns: Column<ProjectSummary>[] = [
    {
      key: 'name',
      header: 'Projeto',
      primary: true,
      render: (p) => (
        <CellTitle
          title={
            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
              {p.name}
              {p.confidential && <EyeOff size={14} aria-label="Confidencial" />}
            </Box>
          }
          sub={p.confidential ? `Executores veem: ${p.nickname}` : p.nickname}
        />
      ),
    },
    { key: 'client', header: 'Cliente', render: (p) => p.clientName },
    {
      key: 'period',
      header: 'Período',
      hideOnMobile: true,
      render: (p) => (p.startDate ? `${formatDay(p.startDate)} a ${formatDay(p.endDate)}` : '—'),
    },
    {
      key: 'sites',
      header: 'Sites',
      align: 'right',
      render: (p) => formatInt(p.siteCount),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (p) => <StatusChip label={p.active ? 'Ativo' : 'Encerrado'} tone={p.active ? 'green' : 'neutral'} />,
    },
  ];

  return (
    <>
      <PageHeading
        eyebrow="Operação"
        title="Projetos"
        subtitle="Cada projeto tem o próprio pipeline de documentos, SLA, metas mensais e sites."
        actions={
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <ExportButton size="medium" disabled={!projects.data?.items.length} onExport={() => exportProjects(projects.data?.items ?? [])} />
            {canCreate && (
              <Button variant="cta" startIcon={<Plus />} onClick={() => setCreating(true)} data-tour="projects-new">
                Novo projeto
              </Button>
            )}
          </Box>
        }
      />
      {projects.isPending ? (
        <LoadingBlock />
      ) : projects.isError ? (
        <ErrorBlock error={projects.error} onRetry={() => projects.refetch()} />
      ) : (
        <Panel tour="projects-list">
          <DataTable
            ariaLabel="Projetos"
            columns={columns}
            rows={projects.data.items}
            rowKey={(p) => p.id}
            onRowClick={(p) => navigate(`${base}/projetos/${p.id}`)}
            empty={
              <EmptyState title="Nenhum projeto ainda">
                {canCreate ? 'Crie o primeiro projeto e depois importe a planilha de demanda do cliente.' : 'Os projetos aparecem aqui quando o superadmin criar o primeiro.'}
              </EmptyState>
            }
          />
        </Panel>
      )}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </>
  );
}
