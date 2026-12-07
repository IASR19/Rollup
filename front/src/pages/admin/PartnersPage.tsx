import { Box, Button, Dialog, IconButton, Tab, Tabs, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, KeyRound, Pencil, Plus, UserPlus, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { AccessLinkDialog } from '@/features/admin/AccessLinkDialog';
import { type AccessLink, type CompanyRow, formatDocument, type PartnerRow, type UserStatus } from '@/features/admin/types';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, fieldError, SelectInput, TextArea, TextInput } from '@/shared/ui/Fields';
import { FormGrid, PageHeading, Panel } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens, type Tone } from '@/theme/tokens';

const LOGIN_STATUS: Record<UserStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Acesso ativo', tone: 'green' },
  PENDING: { label: 'Aguardando 1º acesso', tone: 'yellow' },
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
  onCreated: (name: string, link: AccessLink) => void;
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
        : api.post<{ executor: PartnerRow; accessLink: AccessLink }>('/partners', body);
    },
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['partners'] });
      await qc.invalidateQueries({ queryKey: ['companies'] });
      await qc.invalidateQueries({ queryKey: ['users'] });
      await qc.invalidateQueries({ queryKey: ['lookups'] });
      if (res) onCreated(res.executor.name, res.accessLink);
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
          {save.isPending ? 'Salvando' : editing ? 'Salvar alterações' : 'Cadastrar e gerar acesso'}
        </Button>
      }
    >
      {!editing && (
        <Typography sx={{ fontSize: 14, color: 'text.secondary', mt: -1 }}>A pessoa recebe um link para criar a senha e passa a ver só as atividades atribuídas a ela.</Typography>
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

function ExecutorsTab({ companies, onLink }: { companies: CompanyRow[]; onLink: (name: string, link: AccessLink) => void }) {
  const toast = useToast();
  const [dialog, setDialog] = useState<{ editing: PartnerRow | null } | null>(null);
  const partners = useQuery({ queryKey: ['partners'], queryFn: () => api.get<{ items: PartnerRow[] }>('/partners') });
  const newLink = useMutation({
    mutationFn: (p: PartnerRow) => api.post<AccessLink>(`/users/${p.login!.userId}/access-link`).then((l) => ({ name: p.name, link: l })),
    onSuccess: (r) => onLink(r.name, r.link),
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const columns: Column<PartnerRow>[] = [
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
          {p.active && p.login && p.login.status !== 'INACTIVE' && (
            <Button size="small" variant="outline" startIcon={<KeyRound />} disabled={newLink.isPending} onClick={() => newLink.mutate(p)}>
              {p.login.status === 'PENDING' ? 'Novo convite' : 'Link de acesso'}
            </Button>
          )}
          <Button size="small" variant="outline" startIcon={<Pencil />} onClick={() => setDialog({ editing: p })}>
            Editar
          </Button>
        </Box>
      ),
    },
  ];

  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}>
        <Button variant="cta" startIcon={<UserPlus />} onClick={() => setDialog({ editing: null })}>
          Novo executor
        </Button>
      </Box>
      {partners.isPending ? (
        <LoadingBlock />
      ) : partners.isError ? (
        <ErrorBlock error={partners.error} onRetry={() => partners.refetch()} />
      ) : (
        <Panel>
          <DataTable
            ariaLabel="Executores"
            columns={columns}
            rows={partners.data.items}
            rowKey={(p) => p.id}
            empty={<EmptyState title="Nenhum executor cadastrado">Cadastre quem produz a documentação para começar a distribuir sites.</EmptyState>}
          />
        </Panel>
      )}
      {dialog && <ExecutorDialog editing={dialog.editing} companies={companies} onClose={() => setDialog(null)} onCreated={onLink} />}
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
  const columns: Column<CompanyRow>[] = [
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
  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
        <Typography sx={{ fontSize: 14, color: 'text.secondary', maxWidth: 560 }}>
          Cadastro opcional para agrupar executores pelo CNPJ da empresa. A empresa não dá acesso a nada: cada executor vê só o que é dele.
        </Typography>
        <Button variant="cta" startIcon={<Plus />} onClick={() => setDialog({ editing: null })}>
          Nova empresa
        </Button>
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
  const tab = params.get('aba') === 'empresas' ? 1 : 0;
  const companies = useCompanies();
  const [link, setLink] = useState<{ name: string; link: AccessLink } | null>(null);
  return (
    <>
      <PageHeading eyebrow="Administração" title="Executores" subtitle="Quem produz a documentação. Cada executor tem um login e vê apenas as atividades atribuídas a ele." />
      <Tabs
        value={tab}
        onChange={(_, v: number) => setParams(v === 1 ? { aba: 'empresas' } : {}, { replace: true })}
        sx={{ mb: 2.5, borderBottom: `1px solid ${tokens.line}` }}
        aria-label="Executores e empresas"
      >
        <Tab label="Executores" icon={<UserPlus size={15} />} iconPosition="start" />
        <Tab label="Empresas" icon={<Building2 size={15} />} iconPosition="start" />
      </Tabs>
      {tab === 0 ? <ExecutorsTab companies={companies.data?.items ?? []} onLink={(name, l) => setLink({ name, link: l })} /> : <CompaniesTab companies={companies} />}
      <AccessLinkDialog link={link?.link ?? null} name={link?.name ?? ''} onClose={() => setLink(null)} />
    </>
  );
}
