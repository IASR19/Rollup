import { Box, Button, IconButton, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, Copy, Link2 } from 'lucide-react';
import { useState } from 'react';

import { formatDate } from '@/lib/format';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { fieldError, SelectInput, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { FormGrid, Panel } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens, type Tone } from '@/theme/tokens';

import { CopyField } from './CopyField';
import type { CompanyRow } from './types';

export type SignupLinkStatus = 'ACTIVE' | 'EXPIRED' | 'FULL' | 'REVOKED';

export interface SignupLinkRow {
  id: string;
  label: string | null;
  url: string;
  company: { id: string; name: string | null } | null;
  expiresAt: string;
  maxUses: number | null;
  uses: number;
  status: SignupLinkStatus;
  createdAt: string;
}

const STATUS: Record<SignupLinkStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Ativo', tone: 'green' },
  FULL: { label: 'Limite atingido', tone: 'yellow' },
  EXPIRED: { label: 'Expirado', tone: 'neutral' },
  REVOKED: { label: 'Revogado', tone: 'neutral' },
};

const VALIDITY = [
  { value: '1', label: '1 dia' },
  { value: '3', label: '3 dias' },
  { value: '7', label: '7 dias' },
  { value: '15', label: '15 dias' },
  { value: '30', label: '30 dias' },
  { value: '90', label: '90 dias' },
];

/** Creates a shared sign-up link; then shows it, ready to copy. */
export function CreateSignupLinkDialog({ companies, onClose }: { companies: CompanyRow[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ label: '', companyId: '', days: '7', maxUses: '' });
  const [created, setCreated] = useState<SignupLinkRow | null>(null);
  const set = (key: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [key]: v }));
  const limit = form.maxUses.trim() === '' ? null : Number(form.maxUses);
  const limitInvalid = limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 1000);
  const save = useMutation({
    mutationFn: () =>
      api.post<SignupLinkRow>('/signup-links', {
        label: form.label || null,
        companyId: form.companyId || null,
        days: Number(form.days),
        maxUses: limit,
      }),
    onSuccess: async (link) => {
      await qc.invalidateQueries({ queryKey: ['signup-links'] });
      setCreated(link);
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;

  if (created)
    return (
      <FormDialog title="Link de cadastro pronto" onClose={onClose} onSubmit={onClose} submitLabel="Concluir" cancelLabel={null} dismissible={false} maxWidth={540}>
        <Typography sx={{ fontSize: 14, color: tokens.muted, mt: -1 }}>
          Envie para quem vai se cadastrar como executor. Cada pessoa cria o próprio login e senha.
          {created.maxUses ? ` Aceita até ${created.maxUses} cadastro(s).` : ''} Vale até {formatDate(created.expiresAt)}.
        </Typography>
        <CopyField value={created.url} testId="signup-link" />
        {created.company && <Note tone="info">Quem se cadastrar por este link fica vinculado à empresa {created.company.name}.</Note>}
      </FormDialog>
    );

  return (
    <FormDialog
      title="Gerar link de cadastro"
      subtitle="Um mesmo link para várias pessoas: cada uma faz o próprio cadastro."
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.isError && !fe ? save.error : null}
      submitLabel="Gerar link"
      busyLabel="Gerando"
      submitDisabled={limitInvalid}
      maxWidth={560}
    >
      <TextInput label="Identificação (opcional)" value={form.label} onValueChange={set('label')} help="Só para você reconhecer o link, ex.: turma de dezembro." error={fieldError(fe, 'label')} autoFocus />
      <FormGrid>
        <SelectInput label="Validade" value={form.days} options={VALIDITY} onValueChange={set('days')} error={fieldError(fe, 'days')} />
        <TextInput
          label="Limite de cadastros (opcional)"
          value={form.maxUses}
          onValueChange={set('maxUses')}
          help="Vazio = sem limite até expirar."
          error={limitInvalid ? 'Informe um número de 1 a 1000.' : fieldError(fe, 'maxUses')}
          inputProps={{ inputMode: 'numeric' }}
        />
      </FormGrid>
      <SelectInput
        label="Empresa (opcional)"
        value={form.companyId}
        options={[{ value: '', label: 'Sem empresa — contrato direto' }, ...companies.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))]}
        onValueChange={set('companyId')}
        error={fieldError(fe, 'companyId')}
      />
    </FormDialog>
  );
}

function CopyLinkButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <IconButton
      size="small"
      aria-label="Copiar link"
      title="Copiar link"
      onClick={async () => {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
    </IconButton>
  );
}

/** Admin list of shared sign-up links. */
export function SignupLinksTab({ companies }: { companies: CompanyRow[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<SignupLinkRow | null>(null);
  const links = useQuery({ queryKey: ['signup-links'], queryFn: () => api.get<{ items: SignupLinkRow[] }>('/signup-links') });
  const revoke = useMutation({
    mutationFn: (id: string) => api.post(`/signup-links/${id}/revoke`),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['signup-links'] });
      toast('Link revogado.');
      setRevoking(null);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const columns: Column<SignupLinkRow>[] = [
    {
      key: 'label',
      header: 'Link',
      primary: true,
      render: (l) => <CellTitle title={l.label ?? 'Sem identificação'} sub={l.company?.name ?? 'Sem empresa'} />,
    },
    { key: 'uses', header: 'Cadastros', align: 'right', render: (l) => (l.maxUses ? `${l.uses} de ${l.maxUses}` : l.uses) },
    { key: 'expires', header: 'Válido até', hideOnMobile: true, render: (l) => formatDate(l.expiresAt) },
    { key: 'status', header: 'Situação', render: (l) => <StatusChip label={STATUS[l.status].label} tone={STATUS[l.status].tone} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (l) =>
        l.status === 'ACTIVE' ? (
          <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end' }}>
            <CopyLinkButton url={l.url} />
            <IconButton size="small" aria-label="Revogar link" title="Revogar link" onClick={() => setRevoking(l)}>
              <Ban size={16} />
            </IconButton>
          </Box>
        ) : null,
    },
  ];

  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
        <Typography sx={{ fontSize: 14, color: 'text.secondary', maxWidth: 560 }}>
          Links que várias pessoas usam para se cadastrar sozinhas como executor. Revogue quando não precisar mais.
        </Typography>
        <Button variant="cta" startIcon={<Link2 />} onClick={() => setCreating(true)}>
          Gerar link de cadastro
        </Button>
      </Box>
      {links.isPending ? (
        <LoadingBlock />
      ) : links.isError ? (
        <ErrorBlock error={links.error} onRetry={() => links.refetch()} />
      ) : (
        <Panel>
          <DataTable
            ariaLabel="Links de cadastro"
            columns={columns}
            rows={links.data.items}
            rowKey={(l) => l.id}
            empty={<EmptyState title="Nenhum link de cadastro">Gere um link para várias pessoas se cadastrarem como executor.</EmptyState>}
          />
        </Panel>
      )}
      {creating && <CreateSignupLinkDialog companies={companies} onClose={() => setCreating(false)} />}
      <ConfirmDialog
        open={Boolean(revoking)}
        title="Revogar este link?"
        confirmLabel="Revogar link"
        danger
        busy={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
        onClose={() => setRevoking(null)}
      >
        Ninguém mais consegue se cadastrar por ele. Quem já se cadastrou continua com acesso.
      </ConfirmDialog>
    </>
  );
}
