import { Box, Button, Dialog, IconButton, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LockKeyhole, Pencil, Send, Trash2, UserPlus, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { useAuth } from '@/context/AuthContext';
import { useArea } from '@/context/area';
import { AccessLinkDialog } from '@/features/admin/AccessLinkDialog';
import { NotificationSwitch, notificationSummary } from '@/features/admin/NotificationSwitch';
import { SendWeeklyReportDialog } from '@/features/admin/SendWeeklyReportDialog';
import { DeleteUserDialog } from '@/features/admin/DeleteUserDialog';
import { SetPasswordDialog } from '@/features/admin/SetPasswordDialog';
import { Link as RouterLink } from 'react-router-dom';

import type { AccessLink, AdminNotifications, UserRow, UsersResponse, UserStatus } from '@/features/admin/types';
import { formatDateTime } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/roles';
import { api, ApiError, errorMessage, type Role } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatsRail, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, fieldError, SelectInput, TextInput } from '@/shared/ui/Fields';
import { PageHeading, Panel } from '@/shared/ui/Layout';
import { exportXlsx, sheet } from '@/shared/export/xlsx';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import type { Tone } from '@/theme/tokens';

const STATUS: Record<UserStatus, { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Ativo', tone: 'green' },
  PENDING: { label: 'Aguardando 1º acesso', tone: 'yellow' },
  TEMPORARY: { label: 'Senha provisória', tone: 'blue' },
  LOCKED: { label: 'Bloqueado temporariamente', tone: 'red' },
  INACTIVE: { label: 'Inativo', tone: 'neutral' },
};

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: 'ADMIN', label: 'Administrador — tudo, menos Gestão de IA e criar projeto' },
  { value: 'PMO', label: 'PMO — somente leitura de painéis e relatórios' },
];

interface FormState {
  name: string;
  email: string;
  role: Role | '';
  active: boolean;
  superAdmin: boolean;
  notifications: AdminNotifications;
}

const ALL_ON: AdminNotifications = { deliveries: true, dailyReport: true, weeklyReport: true };

function UserFormDialog({
  open,
  editing,
  onClose,
  onCreated,
}: {
  open: boolean;
  editing: UserRow | null;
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
          active: editing.active,
          superAdmin: editing.superAdmin,
          notifications: editing.notifications ?? ALL_ON,
        }
      : { name: '', email: '', role: '', active: true, superAdmin: false, notifications: ALL_ON },
  );
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const isSelf = editing?.id === me?.id;
  const isExecutor = editing?.role === 'PARTNER';
  // Only a superadmin grants or removes the flag, never on their own account (the API enforces it too).
  const canSetSuper = Boolean(me?.superAdmin) && !isSelf && !isExecutor;
  const superFlag = canSetSuper ? { superAdmin: form.role === 'ADMIN' && form.superAdmin } : {};

  const setNotice = (key: keyof AdminNotifications, on: boolean) => set('notifications', { ...form.notifications, [key]: on });

  const save = useMutation({
    mutationFn: async () => {
      if (editing) {
        return {
          user: await api.patch<UserRow>(`/users/${editing.id}`, {
            name: form.name,
            ...(isExecutor ? {} : { role: form.role }),
            active: form.active,
            ...(form.role === 'ADMIN'
              ? {
                  notifyDeliveries: form.notifications.deliveries,
                  notifyDailyReport: form.notifications.dailyReport,
                  notifyWeeklyReport: form.notifications.weeklyReport,
                }
              : {}),
            ...superFlag,
          }),
        };
      }
      return api.post<{ user: UserRow; accessLink: AccessLink }>('/users', {
        name: form.name,
        email: form.email,
        role: form.role,
        ...superFlag,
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
            A pessoa recebe um link para criar a própria senha. Executores são cadastrados em{' '}
            <Box component={RouterLink} to="/admin/parceiros" sx={{ color: 'inherit', fontWeight: 600 }}>
              Executores
            </Box>
            .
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
        {isExecutor ? (
          <Note>Login de executor. Nome, e-mail e empresa são editados em Executores.</Note>
        ) : (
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
        )}
        {canSetSuper && form.role === 'ADMIN' && (
          <CheckLine checked={form.superAdmin} onChange={(v) => set('superAdmin', v)}>
            Superadmin (também cuida da Gestão de IA e cria projetos)
          </CheckLine>
        )}
        {editing && form.role === 'ADMIN' && (
          <Box role="group" aria-labelledby="user-notices" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography id="user-notices" sx={{ fontSize: 13, fontWeight: 600 }}>
              Notificações (sininho e e-mail)
            </Typography>
            <CheckLine checked={form.notifications.deliveries} onChange={(v) => setNotice('deliveries', v)}>
              Quando um executor entregar uma atividade
            </CheckLine>
            <CheckLine checked={form.notifications.dailyReport} onChange={(v) => setNotice('dailyReport', v)}>
              Relatório diário (toda manhã, sobre o dia anterior)
            </CheckLine>
            <CheckLine checked={form.notifications.weeklyReport} onChange={(v) => setNotice('weeklyReport', v)}>
              Relatório semanal (segunda de manhã, sobre a semana anterior)
            </CheckLine>
          </Box>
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
          <Button type="submit" variant="cta" disabled={save.isPending || !form.name || !form.email || !form.role}>
            {save.isPending ? 'Salvando' : editing ? 'Salvar alterações' : 'Convidar'}
          </Button>
        </Box>
      </Box>
    </Dialog>
  );
}

function exportUsers(rows: UserRow[]) {
  return exportXlsx(
    [
      sheet({
        name: 'Usuários',
        rows,
        columns: [
          { header: 'Nome', value: (u) => u.name, width: 28 },
          { header: 'E-mail', value: (u) => u.email, width: 32 },
          { header: 'Perfil', value: (u) => (u.superAdmin ? 'Superadmin' : ROLE_LABEL[u.role]), width: 14 },
          { header: 'Executor vinculado', value: (u) => u.partner?.name, width: 24 },
          { header: 'Situação', value: (u) => STATUS[u.status].label, width: 20 },
          { header: 'Ativo', value: (u) => u.active, width: 8 },
          { header: 'Notificações', value: (u) => u.notifications && notificationSummary(u.notifications), width: 24 },
          { header: 'Último acesso', value: (u) => u.lastLoginAt, format: 'datetime', width: 17 },
          { header: 'Criado em', value: (u) => u.createdAt, format: 'datetime', width: 17 },
        ],
      }),
    ],
    { fileName: 'usuarios', title: 'Usuários da Rollup' },
  );
}

export default function UsersPage() {
  const toast = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [link, setLink] = useState<{ name: string; link: AccessLink } | null>(null);
  const [passwordFor, setPasswordFor] = useState<UserRow | null>(null);
  const [deleting, setDeleting] = useState<UserRow | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const { user: me } = useAuth();
  // The PMO reads the list; invitations, passwords and editing are the admin's.
  const { canEdit } = useArea();

  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get<UsersResponse>('/users'),
  });

  const newLink = useMutation({
    mutationFn: (u: UserRow) => api.post<AccessLink>(`/users/${u.id}/access-link`).then((l) => ({ name: u.name, link: l })),
    onSuccess: setLink,
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const allColumns: Column<UserRow>[] = [
    {
      key: 'name',
      header: 'Pessoa',
      primary: true,
      render: (u) => <CellTitle title={u.name} sub={u.email} />,
    },
    { key: 'role', header: 'Perfil', render: (u) => (u.superAdmin ? 'Superadmin' : ROLE_LABEL[u.role]) },
    {
      key: 'status',
      header: 'Situação',
      render: (u) => <StatusChip label={STATUS[u.status].label} tone={STATUS[u.status].tone} />,
    },
    {
      key: 'notifications',
      header: 'Notificações',
      render: (u) => (u.notifications && u.active ? <NotificationSwitch user={u} disabled={!canEdit || (u.superAdmin && !me?.superAdmin)} /> : '—'),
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
      render: (u) =>
        // Only the superadmin changes the superadmin's account (the API refuses the others).
        u.superAdmin && !me?.superAdmin ? null : (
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
          {u.active && (
            <Button size="small" variant="outline" startIcon={<LockKeyhole />} onClick={() => setPasswordFor(u)}>
              Definir senha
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
          {u.id !== me?.id && (
            <IconButton size="small" aria-label={`Excluir ${u.name}`} title="Excluir usuário" onClick={() => setDeleting(u)}>
              <Trash2 size={16} />
            </IconButton>
          )}
        </Box>
      ),
    },
  ];
  const columns = canEdit ? allColumns : allColumns.filter((c) => c.key !== 'actions');

  return (
    <>
      <PageHeading
        eyebrow="Administração"
        title="Usuários"
        subtitle="Quem entra na Rollup. Executores veem apenas as próprias atividades; o PMO consulta tudo, sem valores, e não altera nada."
        actions={
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <ExportButton size="medium" disabled={!users.data?.items.length} onExport={() => exportUsers(users.data?.items ?? [])} />
            {canEdit && (
              <Button variant="outline" startIcon={<Send />} onClick={() => setReportOpen(true)}>
                Enviar relatório semanal
              </Button>
            )}
            {canEdit && (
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
            )}
          </Box>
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
                label: 'Executores',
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
      {formOpen && <UserFormDialog open={formOpen} editing={editing} onClose={() => setFormOpen(false)} onCreated={(u, l) => setLink({ name: u.name, link: l })} />}
      {reportOpen && <SendWeeklyReportDialog users={users.data?.items ?? []} onClose={() => setReportOpen(false)} />}
      <AccessLinkDialog link={link?.link ?? null} name={link?.name ?? ''} onClose={() => setLink(null)} />
      {passwordFor && <SetPasswordDialog userId={passwordFor.id} name={passwordFor.name} onClose={() => setPasswordFor(null)} />}
      <DeleteUserDialog
        target={deleting && { userId: deleting.id, name: deleting.name, executor: deleting.role === 'PARTNER' }}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
