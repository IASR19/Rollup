import { Box, Button, Dialog, IconButton, Tab, Tabs, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, FolderKanban, KeyRound, Link2, Pencil, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useArea } from '@/context/area';
import { DeleteUserDialog } from '@/features/admin/DeleteUserDialog';
import { ExecutorProjectsDialog } from '@/features/admin/ExecutorProjectsDialog';
import { SetPasswordDialog } from '@/features/admin/SetPasswordDialog';
import { CreateSignupLinkDialog, SignupLinksTab } from '@/features/admin/SignupLinks';
import { type TemporaryAccess, TemporaryPasswordDialog } from '@/features/admin/TemporaryPasswordDialog';
import { type CompanyRow, formatDocument, type PartnerRow, type UserStatus } from '@/features/admin/types';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, fieldError, SelectInput, TextArea, TextInput } from '@/shared/ui/Fields';
import { FormGrid, PageHeading, Panel } from '@/shared/ui/Layout';
import { exportXlsx, sheet } from '@/shared/export/xlsx';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens, type Tone } from '@/theme/tokens';

const LOGIN_STATUS: Record<UserStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Acesso ativo', tone: 'green' },
  PENDING: { label: 'Aguardando 1º acesso', tone: 'yellow' },
  TEMPORARY: { label: 'Senha provisória', tone: 'blue' },
  LOCKED: { label: 'Bloqueado temporariamente', tone: 'red' },
  INACTIVE: { label: 'Login inativo', tone: 'neutral' },
};

function FormShell({
  title,
  onClose,
  busy,
  onSubmit,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  busy: boolean;
  onSubmit: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} PaperProps={{ sx: { maxWidth: 620, p: { xs: 2.75, sm: 3.5 } } }} aria-labelledby="executor-form-title">
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Typography id="executor-form-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
            {title}
          </Typography>
          <IconButton aria-label="Fechar" onClick={onClose} size="small" disabled={busy}>
            <X size={18} />
          </IconButton>
        </Box>
        {children}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.25, borderTop: 1, borderColor: 'divider', pt: 2.5, mt: 0.5 }}>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          {footer}
        </Box>
      </Box>
    </Dialog>
  );
}

// --- executors ---

interface ExecutorForm {
  name: string;
  email: string;
  document: string;
  companyId: string;
  contactPhone: string;
  notes: string;
  active: boolean;
}

function ExecutorDialog({
  editing,
  companies,
  onClose,
  onCreated,
}: {
  editing: PartnerRow | null;
  companies: CompanyRow[];
  onClose: () => void;
  onCreated: (access: TemporaryAccess) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<ExecutorForm>(() => ({
    name: editing?.name ?? '',
    email: editing?.login?.email ?? '',
    document: editing?.document ?? '',
    companyId: editing?.company?.id ?? '',
    contactPhone: editing?.contactPhone ?? '',
    notes: editing?.notes ?? '',
    active: editing?.active ?? true,
  }));
  const set = <K extends keyof ExecutorForm>(key: K, value: ExecutorForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const save = useMutation({
    mutationFn: () => {
      const body = { name: form.name, email: form.email, document: form.document, companyId: form.companyId || null, contactPhone: form.contactPhone, notes: form.notes };
      return editing
        ? api.patch<PartnerRow>(`/partners/${editing.id}`, { ...body, active: form.active }).then(() => null)
        : api.post<{ executor: PartnerRow; temporaryPassword: string }>('/partners', body);
    },
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['partners'] });
      await qc.invalidateQueries({ queryKey: ['companies'] });
      await qc.invalidateQueries({ queryKey: ['users'] });
      await qc.invalidateQueries({ queryKey: ['lookups'] });
      if (res) onCreated({ name: res.executor.name, email: res.executor.login?.email ?? form.email, password: res.temporaryPassword });
      else toast('Executor atualizado.');
      onClose();
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  const options = companies.filter((c) => c.active || c.id === form.companyId);

  return (
    <FormShell
      title={editing ? 'Editar executor' : 'Novo executor'}
      onClose={onClose}
      busy={save.isPending}
      onSubmit={() => save.mutate()}
      footer={
        <Button type="submit" variant="cta" disabled={save.isPending || !form.name || !form.email}>
          {save.isPending ? 'Salvando' : editing ? 'Salvar alterações' : 'Cadastrar e gerar senha'}
        </Button>
      }
    >
      {!editing && (
        <Typography sx={{ fontSize: 14, color: 'text.secondary', mt: -1 }}>A Rollup gera uma senha provisória para você entregar à pessoa; no primeiro acesso ela cria a própria senha e passa a ver só as atividades atribuídas a ela.</Typography>
      )}
      {save.isError && !fe && <Note tone="red">{errorMessage(save.error)}</Note>}
      <FormGrid>
        <TextInput label="Nome do executor" value={form.name} onValueChange={(v) => set('name', v)} error={fieldError(fe, 'name')} required autoFocus />
        <TextInput label="E-mail (login)" type="email" value={form.email} onValueChange={(v) => set('email', v)} error={fieldError(fe, 'email')} required />
        <TextInput
          label="CNPJ do contrato (opcional)"
          value={form.document}
          onValueChange={(v) => set('document', v)}
          error={fieldError(fe, 'document')}
          inputProps={{ inputMode: 'numeric' }}
        />
        <SelectInput
          label="Empresa (opcional)"
          value={form.companyId}
          options={[{ value: '', label: 'Sem empresa — contrato direto' }, ...options.map((c) => ({ value: c.id, label: c.name }))]}
          onValueChange={(v) => set('companyId', v)}
          error={fieldError(fe, 'companyId')}
        />
        <TextInput label="Telefone (opcional)" value={form.contactPhone} onValueChange={(v) => set('contactPhone', v)} error={fieldError(fe, 'contactPhone')} />
      </FormGrid>
      <TextArea label="Observações (opcional)" rows={3} value={form.notes} onValueChange={(v) => set('notes', v)} error={fieldError(fe, 'notes')} />
      {editing && (
        <CheckLine checked={form.active} onChange={(v) => set('active', v)}>
          Executor ativo (desmarcar encerra a sessão e bloqueia o acesso)
        </CheckLine>
      )}
    </FormShell>
  );
}

/** "Novo executor": register the person yourself or share a sign-up link. */
function NewExecutorChoice({ onManual, onLink, onClose }: { onManual: () => void; onLink: () => void; onClose: () => void }) {
  const option = (icon: ReactNode, title: string, text: string, onClick: () => void) => (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        display: 'flex',
        gap: 1.75,
        alignItems: 'flex-start',
        textAlign: 'left',
        width: '100%',
        p: 2,
        border: `1px solid ${tokens.line}`,
        borderRadius: `${tokens.radius}px`,
        background: tokens.white,
        color: tokens.ink,
        cursor: 'pointer',
        font: 'inherit',
        '&:hover, &:focus-visible': { borderColor: tokens.primary, background: tokens.highlight },
      }}
    >
      <Box sx={{ color: tokens.primary, mt: 0.25, display: 'flex' }}>{icon}</Box>
      <Box>
        <Box sx={{ fontWeight: 700, fontSize: 15, fontFamily: tokens.fontDisplay }}>{title}</Box>
        <Box sx={{ fontSize: 13.5, color: tokens.muted, mt: 0.5, lineHeight: 1.5 }}>{text}</Box>
      </Box>
    </Box>
  );
  return (
    <Dialog open onClose={onClose} PaperProps={{ sx: { maxWidth: 520, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="new-executor-title">
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography id="new-executor-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
          Novo executor
        </Typography>
        <IconButton aria-label="Fechar" onClick={onClose} size="small">
          <X size={18} />
        </IconButton>
      </Box>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        {option(<UserPlus size={20} />, 'Cadastrar manualmente', 'Você informa nome e e-mail; a Rollup gera uma senha provisória que a pessoa troca no primeiro acesso.', onManual)}
        {option(<Link2 size={20} />, 'Gerar link de cadastro', 'Um mesmo link para várias pessoas: cada uma preenche o próprio cadastro e cria a senha.', onLink)}
      </Box>
    </Dialog>
  );
}

/** The projects the executor can open: linked by the admin or through a task (both open the Docs auxiliares). */
function ProjectsCell({ executor }: { executor: PartnerRow }) {
  const all = new Map([...executor.projects.linked, ...executor.projects.viaTasks].map((p) => [p.id, p.name]));
  if (!all.size)
    return (
      <Box component="span" sx={{ color: tokens.muted }}>
        Nenhum
      </Box>
    );
  const names = [...all.values()];
  const linked = executor.projects.linked.length;
  return (
    <Box title={names.join(', ')} sx={{ fontSize: 13.5, lineHeight: 1.4 }}>
      {names.slice(0, 2).join(', ')}
      {names.length > 2 && <Box component="span" sx={{ color: tokens.muted }}>{` +${names.length - 2}`}</Box>}
      {linked > 0 && <Box sx={{ fontSize: 12, color: tokens.muted }}>{linked === 1 ? '1 liberado sem tarefa' : `${linked} liberados sem tarefa`}</Box>}
    </Box>
  );
}

const executorSituation = (p: PartnerRow) => (!p.active ? 'Inativo' : p.login ? LOGIN_STATUS[p.login.status].label : 'Sem login');

function exportExecutors(rows: PartnerRow[]) {
  return exportXlsx(
    [
      sheet({
        name: 'Executores',
        rows,
        columns: [
          { header: 'Executor', value: (p) => p.name, width: 28 },
          { header: 'E-mail (login)', value: (p) => p.login?.email, width: 30 },
          { header: 'Empresa', value: (p) => p.company?.name ?? 'Contrato direto', width: 24 },
          { header: 'CNPJ', value: (p) => formatDocument(p.document ?? p.company?.document ?? null), width: 20 },
          { header: 'Telefone', value: (p) => p.contactPhone, width: 16 },
          { header: 'Situação', value: executorSituation, width: 18 },
          { header: 'Último acesso', value: (p) => p.login?.lastLoginAt, format: 'datetime', width: 17 },
          { header: 'Projetos liberados', value: (p) => p.projects.linked.map((x) => x.name).join(', '), width: 30 },
          { header: 'Projetos com tarefa', value: (p) => p.projects.viaTasks.map((x) => x.name).join(', '), width: 30 },
          { header: 'Observações', value: (p) => p.notes, width: 30 },
          { header: 'Cadastrado em', value: (p) => p.createdAt, format: 'datetime', width: 17 },
        ],
      }),
    ],
    { fileName: 'executores', title: 'Executores' },
  );
}

function exportCompanies(rows: CompanyRow[]) {
  return exportXlsx(
    [
      sheet({
        name: 'Empresas',
        rows,
        columns: [
          { header: 'Empresa', value: (c) => c.name, width: 30 },
          { header: 'CNPJ', value: (c) => formatDocument(c.document), width: 20 },
          { header: 'Executores ativos', value: (c) => c.executors, format: 'int', width: 16 },
          { header: 'Situação', value: (c) => (c.active ? 'Ativa' : 'Inativa'), width: 10 },
          { header: 'Observações', value: (c) => c.notes, width: 36 },
        ],
      }),
    ],
    { fileName: 'empresas', title: 'Empresas dos executores' },
  );
}

function ExecutorsTab({ companies, onCreated }: { companies: CompanyRow[]; onCreated: (access: TemporaryAccess) => void }) {
  const [dialog, setDialog] = useState<{ editing: PartnerRow | null } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [passwordFor, setPasswordFor] = useState<PartnerRow | null>(null);
  const [deleting, setDeleting] = useState<PartnerRow | null>(null);
  const [projectsFor, setProjectsFor] = useState<PartnerRow | null>(null);
  const { canEdit } = useArea();
  const partners = useQuery({ queryKey: ['partners'], queryFn: () => api.get<{ items: PartnerRow[] }>('/partners') });

  const allColumns: Column<PartnerRow>[] = [
    { key: 'name', header: 'Executor', primary: true, render: (p) => <CellTitle title={p.name} sub={p.login?.email} /> },
    {
      key: 'company',
      header: 'Empresa',
      render: (p) =>
        p.company?.name ?? (
          <Box component="span" sx={{ color: tokens.muted }}>
            Contrato direto
          </Box>
        ),
    },
    { key: 'doc', header: 'CNPJ', hideOnMobile: true, render: (p) => formatDocument(p.document ?? p.company?.document ?? null) },
    { key: 'projects', header: 'Projetos', render: (p) => <ProjectsCell executor={p} /> },
    {
      key: 'status',
      header: 'Situação',
      render: (p) =>
        !p.active ? (
          <StatusChip label="Inativo" tone="neutral" />
        ) : p.login ? (
          <StatusChip label={LOGIN_STATUS[p.login.status].label} tone={LOGIN_STATUS[p.login.status].tone} />
        ) : (
          <StatusChip label="Sem login" tone="yellow" />
        ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (p) => (
        <Box sx={{ display: 'flex', gap: 0.75, justifyContent: 'flex-end' }}>
          <Button size="small" variant="outline" startIcon={<FolderKanban />} onClick={() => setProjectsFor(p)}>
            Projetos
          </Button>
          {p.active && p.login && p.login.status !== 'INACTIVE' && (
            <Button size="small" variant="outline" startIcon={<KeyRound />} onClick={() => setPasswordFor(p)}>
              Definir senha
            </Button>
          )}
          <Button size="small" variant="outline" startIcon={<Pencil />} onClick={() => setDialog({ editing: p })}>
            Editar
          </Button>
          {p.login && (
            <IconButton size="small" aria-label={`Excluir ${p.name}`} title="Excluir executor" onClick={() => setDeleting(p)}>
              <Trash2 size={16} />
            </IconButton>
          )}
        </Box>
      ),
    },
  ];
  // The PMO reads the list; registering, editing and access are the admin's.
  const columns = canEdit ? allColumns : allColumns.filter((c) => c.key !== 'actions');

  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
        <ExportButton size="medium" disabled={!partners.data?.items.length} onExport={() => exportExecutors(partners.data?.items ?? [])} />
        {canEdit && (
          <Button variant="cta" startIcon={<UserPlus />} onClick={() => setChoosing(true)} data-tour="partners-new">
            Novo executor
          </Button>
        )}
      </Box>
      {partners.isPending ? (
        <LoadingBlock />
      ) : partners.isError ? (
        <ErrorBlock error={partners.error} onRetry={() => partners.refetch()} />
      ) : (
        <Panel tour="partners-list">
          <DataTable
            ariaLabel="Executores"
            columns={columns}
            rows={partners.data.items}
            rowKey={(p) => p.id}
            empty={<EmptyState title="Nenhum executor cadastrado">Cadastre quem produz a documentação para começar a distribuir sites.</EmptyState>}
          />
        </Panel>
      )}
      {choosing && (
        <NewExecutorChoice
          onClose={() => setChoosing(false)}
          onManual={() => {
            setChoosing(false);
            setDialog({ editing: null });
          }}
          onLink={() => {
            setChoosing(false);
            setLinkOpen(true);
          }}
        />
      )}
      {dialog && <ExecutorDialog editing={dialog.editing} companies={companies} onClose={() => setDialog(null)} onCreated={onCreated} />}
      {linkOpen && <CreateSignupLinkDialog companies={companies} onClose={() => setLinkOpen(false)} />}
      {projectsFor && <ExecutorProjectsDialog executor={projectsFor} onClose={() => setProjectsFor(null)} />}
      {passwordFor?.login && <SetPasswordDialog userId={passwordFor.login.userId} name={passwordFor.name} onClose={() => setPasswordFor(null)} />}
      <DeleteUserDialog
        target={deleting?.login ? { userId: deleting.login.userId, name: deleting.name, executor: true } : null}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

// --- companies ---

function CompanyDialog({ editing, onClose }: { editing: CompanyRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ name: editing?.name ?? '', document: editing?.document ?? '', notes: editing?.notes ?? '', active: editing?.active ?? true });
  const save = useMutation({
    mutationFn: () => {
      const body = { name: form.name, document: form.document, notes: form.notes };
      return editing ? api.patch(`/companies/${editing.id}`, { ...body, active: form.active }) : api.post('/companies', body);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['companies'] });
      await qc.invalidateQueries({ queryKey: ['partners'] });
      toast(editing ? 'Empresa atualizada.' : 'Empresa cadastrada.');
      onClose();
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  return (
    <FormShell
      title={editing ? 'Editar empresa' : 'Nova empresa'}
      onClose={onClose}
      busy={save.isPending}
      onSubmit={() => save.mutate()}
      footer={
        <Button type="submit" variant="cta" disabled={save.isPending || !form.name}>
          {save.isPending ? 'Salvando' : editing ? 'Salvar alterações' : 'Cadastrar empresa'}
        </Button>
      }
    >
      {save.isError && !fe && <Note tone="red">{errorMessage(save.error)}</Note>}
      <FormGrid>
        <TextInput label="Nome da empresa" value={form.name} onValueChange={(v) => setForm((f) => ({ ...f, name: v }))} error={fieldError(fe, 'name')} required autoFocus />
        <TextInput
          label="CNPJ (opcional)"
          value={form.document}
          onValueChange={(v) => setForm((f) => ({ ...f, document: v }))}
          error={fieldError(fe, 'document')}
          inputProps={{ inputMode: 'numeric' }}
        />
      </FormGrid>
      <TextArea label="Observações (opcional)" rows={3} value={form.notes} onValueChange={(v) => setForm((f) => ({ ...f, notes: v }))} error={fieldError(fe, 'notes')} />
      {editing && (
        <CheckLine checked={form.active} onChange={(v) => setForm((f) => ({ ...f, active: v }))}>
          Empresa ativa (inativa não aparece para novos vínculos; não afeta o acesso de ninguém)
        </CheckLine>
      )}
    </FormShell>
  );
}

function CompaniesTab({ companies }: { companies: ReturnType<typeof useCompanies> }) {
  const [dialog, setDialog] = useState<{ editing: CompanyRow | null } | null>(null);
  const { canEdit } = useArea();
  const allColumns: Column<CompanyRow>[] = [
    { key: 'name', header: 'Empresa', primary: true, render: (c) => <CellTitle title={c.name} sub={c.notes ?? undefined} /> },
    { key: 'doc', header: 'CNPJ', render: (c) => formatDocument(c.document) },
    { key: 'executors', header: 'Executores ativos', align: 'right', render: (c) => c.executors },
    { key: 'status', header: 'Situação', render: (c) => <StatusChip label={c.active ? 'Ativa' : 'Inativa'} tone={c.active ? 'green' : 'neutral'} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (c) => (
        <Button size="small" variant="outline" startIcon={<Pencil />} onClick={() => setDialog({ editing: c })}>
          Editar
        </Button>
      ),
    },
  ];
  const columns = canEdit ? allColumns : allColumns.filter((c) => c.key !== 'actions');
  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
        <Typography sx={{ fontSize: 14, color: 'text.secondary', maxWidth: 560 }}>
          Cadastro opcional para agrupar executores pelo CNPJ da empresa. A empresa não dá acesso a nada: cada executor vê só o que é dele.
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <ExportButton size="medium" disabled={!companies.data?.items.length} onExport={() => exportCompanies(companies.data?.items ?? [])} />
          {canEdit && (
            <Button variant="cta" startIcon={<Plus />} onClick={() => setDialog({ editing: null })}>
              Nova empresa
            </Button>
          )}
        </Box>
      </Box>
      {companies.isPending ? (
        <LoadingBlock />
      ) : companies.isError ? (
        <ErrorBlock error={companies.error} onRetry={() => companies.refetch()} />
      ) : (
        <Panel>
          <DataTable
            ariaLabel="Empresas"
            columns={columns}
            rows={companies.data.items}
            rowKey={(c) => c.id}
            empty={<EmptyState title="Nenhuma empresa cadastrada">Executores com contrato direto não precisam de empresa.</EmptyState>}
          />
        </Panel>
      )}
      {dialog && <CompanyDialog editing={dialog.editing} onClose={() => setDialog(null)} />}
    </>
  );
}

function useCompanies() {
  return useQuery({ queryKey: ['companies'], queryFn: () => api.get<{ items: CompanyRow[] }>('/companies') });
}

export default function PartnersPage() {
  const [params, setParams] = useSearchParams();
  // The signup links carry a secret code: admin only (the API refuses them to the PMO too).
  const { canEdit } = useArea();
  const tab = params.get('aba') === 'empresas' ? 1 : params.get('aba') === 'links' && canEdit ? 2 : 0;
  const companies = useCompanies();
  const [access, setAccess] = useState<TemporaryAccess | null>(null);
  return (
    <>
      <PageHeading eyebrow="Administração" title="Executores" subtitle="Quem produz a documentação. Cada executor tem um login e vê apenas as atividades atribuídas a ele." />
      <Tabs
        value={tab}
        onChange={(_, v: number) => setParams(v === 1 ? { aba: 'empresas' } : v === 2 ? { aba: 'links' } : {}, { replace: true })}
        sx={{ mb: 2.5, borderBottom: `1px solid ${tokens.line}` }}
        aria-label="Executores e empresas"
      >
        <Tab label="Executores" icon={<UserPlus size={15} />} iconPosition="start" />
        <Tab label="Empresas" icon={<Building2 size={15} />} iconPosition="start" />
        {canEdit && <Tab label="Links de cadastro" icon={<Link2 size={15} />} iconPosition="start" />}
      </Tabs>
      {tab === 0 ? (
        <ExecutorsTab companies={companies.data?.items ?? []} onCreated={setAccess} />
      ) : tab === 1 ? (
        <CompaniesTab companies={companies} />
      ) : (
        <SignupLinksTab companies={companies.data?.items ?? []} />
      )}
      {access && <TemporaryPasswordDialog access={access} onClose={() => setAccess(null)} />}
    </>
  );
}
