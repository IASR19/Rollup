import { Box, Button, Dialog, IconButton, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, UserPlus, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { useAuth } from '@/context/AuthContext';
import { AccessLinkDialog } from '@/features/admin/AccessLinkDialog';
import type { AccessLink, PartnerRow, UserRow, UsersResponse, UserStatus } from '@/features/admin/types';
import { formatDateTime } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/roles';
import { api, ApiError, errorMessage, type Role } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatsRail, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, fieldError, SelectInput, TextInput } from '@/shared/ui/Fields';
import { PageHeading, Panel } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import type { Tone } from '@/theme/tokens';

const STATUS: Record<UserStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Ativo', tone: 'green' },
  PENDING: { label: 'Aguardando 1º acesso', tone: 'yellow' },
  LOCKED: { label: 'Bloqueado temporariamente', tone: 'red' },
  INACTIVE: { label: 'Inativo', tone: 'neutral' },
};

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  {
    value: 'PARTNER',
    label: 'Parceiro — executa as atividades atribuídas à empresa',
  },
  { value: 'ADMIN', label: 'Administrador — acesso total' },
  { value: 'PMO', label: 'PMO — somente leitura de painéis e relatórios' },
];

interface FormState {
  name: string;
  email: string;
  role: Role | '';
  partnerId: string;
  active: boolean;
}

function UserFormDialog({
  open,
  editing,
  partners,
  onClose,
  onCreated,
}: {
  open: boolean;
  editing: UserRow | null;
  partners: PartnerRow[];
  onClose: () => void;
  onCreated: (user: UserRow, link: AccessLink) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const { user: me } = useAuth();
  const [form, setForm] = useState<FormState>(() =>
    editing
      ? {
          name: editing.name,
          email: editing.email,
          role: editing.role,
          partnerId: editing.partner?.id ?? '',
          active: editing.active,
        }
      : { name: '', email: '', role: '', partnerId: '', active: true },
  );
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const isSelf = editing?.id === me?.id;

  const save = useMutation({
    mutationFn: async () => {
      const partnerId = form.role === 'PARTNER' ? form.partnerId || null : null;
      if (editing) {
        return {
          user: await api.patch<UserRow>(`/users/${editing.id}`, {
            name: form.name,
            role: form.role,
            partnerId,
            active: form.active,
          }),
        };
      }
      return api.post<{ user: UserRow; accessLink: AccessLink }>('/users', {
        name: form.name,
        email: form.email,
        role: form.role,
        partnerId,
      });
    },
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['users'] });
      if ('accessLink' in res && res.accessLink) onCreated(res.user, res.accessLink);
      else toast('Usuário atualizado.');
      onClose();
    },
  });

  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  const activePartners = partners.filter((p) => p.active || p.id === form.partnerId);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Dialog open={open} onClose={save.isPending ? undefined : onClose} PaperProps={{ sx: { maxWidth: 540, p: { xs: 2.75, sm: 3.5 } } }} aria-labelledby="user-form-title">
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Typography id="user-form-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
            {editing ? 'Editar usuário' : 'Convidar usuário'}
          </Typography>
          <IconButton aria-label="Fechar" onClick={onClose} size="small" disabled={save.isPending}>
            <X size={18} />
          </IconButton>
        </Box>
        {!editing && (
          <Typography sx={{ fontSize: 14, color: 'text.secondary', mt: -1 }}>
            A pessoa recebe um link para criar a própria senha. Você também pode copiar o link e enviar.
          </Typography>
        )}
        {save.isError && !fe && <Note tone="red">{errorMessage(save.error)}</Note>}
        <TextInput label="Nome" value={form.name} onValueChange={(v) => set('name', v)} error={fieldError(fe, 'name')} required autoFocus />
        <TextInput
          label="E-mail"
          type="email"
          value={form.email}
          onValueChange={(v) => set('email', v)}
          error={fieldError(fe, 'email')}
          disabled={Boolean(editing)}
          help={editing ? 'O e-mail é o login e não pode ser alterado.' : undefined}
          required
        />
        <SelectInput
          label="Perfil"
          value={form.role}
          placeholder="Escolha o perfil"
          options={ROLE_OPTIONS}
          onValueChange={(v) => set('role', v as Role)}
          disabled={isSelf}
          help={isSelf ? 'Você não pode alterar o próprio perfil.' : undefined}
          error={fieldError(fe, 'role')}
        />
        {form.role === 'PARTNER' && (
          <SelectInput
            label="Empresa parceira"
            value={form.partnerId}
            placeholder={activePartners.length ? 'Escolha a empresa' : 'Cadastre um parceiro primeiro'}
            options={activePartners.map((p) => ({
              value: p.id,
              label: p.name,
            }))}
            onValueChange={(v) => set('partnerId', v)}
            help="Todas as pessoas da empresa veem as atividades atribuídas a ela."
            error={fieldError(fe, 'partnerId')}
          />
        )}
        {editing && !isSelf && (
          <CheckLine checked={form.active} onChange={(v) => set('active', v)}>
            Usuário ativo (desmarque para bloquear o acesso imediatamente)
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
          <Button type="submit" variant="cta" disabled={save.isPending || !form.name || !form.email || !form.role || (form.role === 'PARTNER' && !form.partnerId)}>
            {save.isPending ? 'Salvando' : editing ? 'Salvar alterações' : 'Convidar'}
          </Button>
        </Box>
      </Box>
    </Dialog>
  );
}

export default function UsersPage() {
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [link, setLink] = useState<{ name: string; link: AccessLink } | null>(null);

  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get<UsersResponse>('/users'),
  });
  const partners = useQuery({
    queryKey: ['partners'],
    queryFn: () => api.get<{ items: PartnerRow[] }>('/partners'),
  });

  const newLink = useMutation({
    mutationFn: (u: UserRow) => api.post<AccessLink>(`/users/${u.id}/access-link`).then((l) => ({ name: u.name, link: l })),
    onSuccess: setLink,
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const columns: Column<UserRow>[] = [
    {
      key: 'name',
      header: 'Pessoa',
      primary: true,
      render: (u) => <CellTitle title={u.name} sub={u.email} />,
    },
    { key: 'role', header: 'Perfil', render: (u) => ROLE_LABEL[u.role] },
    {
      key: 'partner',
      header: 'Empresa',
      render: (u) => u.partner?.name ?? '—',
    },
    {
      key: 'status',
      header: 'Situação',
      render: (u) => <StatusChip label={STATUS[u.status].label} tone={STATUS[u.status].tone} />,
    },
    {
      key: 'last',
      header: 'Último acesso',
      hideOnMobile: true,
      render: (u) => formatDateTime(u.lastLoginAt),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (u) => (
        <Box sx={{ display: 'flex', gap: 0.75, justifyContent: 'flex-end' }}>
          {u.active && (
            <Button
              size="small"
              variant="outline"
              startIcon={<KeyRound />}
              disabled={newLink.isPending}
              onClick={() => newLink.mutate(u)}
              title={u.status === 'PENDING' ? 'Gerar novo convite' : 'Gerar link para nova senha (também desbloqueia)'}
            >
              {u.status === 'PENDING' ? 'Novo convite' : 'Link de acesso'}
            </Button>
          )}
          <Button
            size="small"
            variant="outline"
            startIcon={<Pencil />}
            onClick={() => {
              setEditing(u);
              setFormOpen(true);
            }}
          >
            Editar
          </Button>
        </Box>
      ),
    },
  ];

  return (
    <>
      <PageHeading
        eyebrow="Administração"
        title="Usuários"
        subtitle="Quem entra na Rollup. Parceiros veem apenas o que é da própria empresa; o PMO só consulta painéis e relatórios."
        actions={
          <Button
            variant="cta"
            startIcon={<UserPlus />}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            Convidar usuário
          </Button>
        }
      />
      {users.isPending ? (
        <LoadingBlock />
      ) : users.isError ? (
        <ErrorBlock error={users.error} onRetry={() => users.refetch()} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <StatsRail
            items={[
              {
                label: 'Administradores',
                value: String(users.data.summary.admins),
              },
              {
                label: 'Parceiros',
                value: String(users.data.summary.partners),
              },
              { label: 'PMO', value: String(users.data.summary.pmo) },
              {
                label: 'Aguardando 1º acesso',
                value: String(users.data.summary.pending),
              },
            ]}
          />
          <Panel>
            <DataTable ariaLabel="Usuários" columns={columns} rows={users.data.items} rowKey={(u) => u.id} empty={<EmptyState title="Nenhum usuário cadastrado" />} />
          </Panel>
        </Box>
      )}
      {formOpen && (
        <UserFormDialog
          open={formOpen}
          editing={editing}
          partners={partners.data?.items ?? []}
          onClose={() => setFormOpen(false)}
          onCreated={(u, l) => setLink({ name: u.name, link: l })}
        />
      )}
      <AccessLinkDialog link={link?.link ?? null} name={link?.name ?? ''} onClose={() => setLink(null)} />
    </>
  );
}
