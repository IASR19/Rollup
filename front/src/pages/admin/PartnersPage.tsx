import { Box, Button, Dialog, IconButton, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { formatDocument, PARTNER_KIND_LABEL, type PartnerKind, type PartnerRow } from '@/features/admin/types';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, fieldError, SelectInput, TextArea, TextInput } from '@/shared/ui/Fields';
import { FormGrid, PageHeading, Panel } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';

interface FormState {
  name: string;
  kind: PartnerKind | '';
  document: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
  active: boolean;
}

function PartnerFormDialog({ editing, onClose }: { editing: PartnerRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => ({
    name: editing?.name ?? '',
    kind: editing?.kind ?? '',
    document: editing?.document ?? '',
    contactEmail: editing?.contactEmail ?? '',
    contactPhone: editing?.contactPhone ?? '',
    notes: editing?.notes ?? '',
    active: editing?.active ?? true,
  }));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name,
        kind: form.kind,
        document: form.document,
        contactEmail: form.contactEmail,
        contactPhone: form.contactPhone,
        notes: form.notes,
      };
      return editing
        ? api.patch<PartnerRow>(`/partners/${editing.id}`, {
            ...body,
            active: form.active,
          })
        : api.post<PartnerRow>('/partners', body);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['partners'] });
      await qc.invalidateQueries({ queryKey: ['users'] });
      toast(editing ? 'Parceiro atualizado.' : 'Parceiro cadastrado. Agora convide as pessoas da empresa em Usuários.');
      onClose();
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Dialog open onClose={save.isPending ? undefined : onClose} PaperProps={{ sx: { maxWidth: 620, p: { xs: 2.75, sm: 3.5 } } }} aria-labelledby="partner-form-title">
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Typography id="partner-form-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
            {editing ? 'Editar parceiro' : 'Novo parceiro'}
          </Typography>
          <IconButton aria-label="Fechar" onClick={onClose} size="small" disabled={save.isPending}>
            <X size={18} />
          </IconButton>
        </Box>
        {save.isError && !fe && <Note tone="red">{errorMessage(save.error)}</Note>}
        <FormGrid>
          <TextInput label="Nome" value={form.name} onValueChange={(v) => set('name', v)} error={fieldError(fe, 'name')} required autoFocus />
          <SelectInput
            label="Tipo"
            value={form.kind}
            placeholder="Escolha o tipo"
            options={[
              { value: 'COMPANY', label: 'Empresa (várias pessoas)' },
              { value: 'INDIVIDUAL', label: 'Profissional PJ (uma pessoa)' },
            ]}
            onValueChange={(v) => set('kind', v as PartnerKind)}
            error={fieldError(fe, 'kind')}
          />
          <TextInput
            label="CNPJ ou CPF (opcional)"
            value={form.document}
            onValueChange={(v) => set('document', v)}
            error={fieldError(fe, 'document')}
            inputProps={{ inputMode: 'numeric' }}
          />
          <TextInput label="Telefone (opcional)" value={form.contactPhone} onValueChange={(v) => set('contactPhone', v)} error={fieldError(fe, 'contactPhone')} />
        </FormGrid>
        <TextInput
          label="E-mail de contato (opcional)"
          type="email"
          value={form.contactEmail}
          onValueChange={(v) => set('contactEmail', v)}
          error={fieldError(fe, 'contactEmail')}
        />
        <TextArea label="Observações (opcional)" rows={3} value={form.notes} onValueChange={(v) => set('notes', v)} error={fieldError(fe, 'notes')} />
        {editing && (
          <CheckLine checked={form.active} onChange={(v) => set('active', v)}>
            Parceiro ativo (desmarcar bloqueia o acesso de todas as pessoas da empresa)
          </CheckLine>
        )}
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 1.25,
            borderTop: 1,
            borderColor: 'divider',
            pt: 2.5,
            mt: 0.5,
          }}
        >
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>
            Cancelar
          </Button>
          <Button type="submit" variant="cta" disabled={save.isPending || !form.name || !form.kind}>
            {save.isPending ? 'Salvando' : editing ? 'Salvar alterações' : 'Cadastrar parceiro'}
          </Button>
        </Box>
      </Box>
    </Dialog>
  );
}

export default function PartnersPage() {
  const [dialog, setDialog] = useState<{ editing: PartnerRow | null } | null>(null);
  const partners = useQuery({
    queryKey: ['partners'],
    queryFn: () => api.get<{ items: PartnerRow[] }>('/partners'),
  });

  const columns: Column<PartnerRow>[] = [
    {
      key: 'name',
      header: 'Parceiro',
      primary: true,
      render: (p) => <CellTitle title={p.name} sub={p.contactEmail ?? undefined} />,
    },
    { key: 'kind', header: 'Tipo', render: (p) => PARTNER_KIND_LABEL[p.kind] },
    {
      key: 'doc',
      header: 'CNPJ / CPF',
      hideOnMobile: true,
      render: (p) => formatDocument(p.document),
    },
    {
      key: 'users',
      header: 'Pessoas',
      align: 'right',
      render: (p) => p.userCount,
    },
    {
      key: 'status',
      header: 'Situação',
      render: (p) => <StatusChip label={p.active ? 'Ativo' : 'Inativo'} tone={p.active ? 'green' : 'neutral'} />,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (p) => (
        <Button size="small" variant="outline" startIcon={<Pencil />} onClick={() => setDialog({ editing: p })}>
          Editar
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeading
        eyebrow="Administração"
        title="Parceiros"
        subtitle="Empresas e profissionais PJ que produzem a documentação. Um parceiro nunca vê outro parceiro."
        actions={
          <Button variant="cta" startIcon={<Plus />} onClick={() => setDialog({ editing: null })}>
            Novo parceiro
          </Button>
        }
      />
      {partners.isPending ? (
        <LoadingBlock />
      ) : partners.isError ? (
        <ErrorBlock error={partners.error} onRetry={() => partners.refetch()} />
      ) : (
        <Panel>
          <DataTable
            ariaLabel="Parceiros"
            columns={columns}
            rows={partners.data.items}
            rowKey={(p) => p.id}
            empty={<EmptyState title="Nenhum parceiro cadastrado">Cadastre a primeira empresa ou profissional PJ para começar a distribuir sites.</EmptyState>}
          />
        </Panel>
      )}
      {dialog && <PartnerFormDialog editing={dialog.editing} onClose={() => setDialog(null)} />}
    </>
  );
}
