import { Box, Button, IconButton } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { useArea } from '@/context/area';
import { useDeliverableTypes, useScopes } from '@/features/projects/queries';
import type { CatalogItem, DeliverableTypeItem } from '@/features/projects/types';
import { formatDay } from '@/lib/format';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, fieldError, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { ActionBar, Between, PageHeading, Panel, PanelBody, PanelHead, TwoCol } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

type Editing = { kind: 'scope'; item: CatalogItem | null } | { kind: 'type'; item: DeliverableTypeItem | null };

function CatalogDialog({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const item = editing.item;
  const [name, setName] = useState(item?.name ?? '');
  const [code, setCode] = useState(editing.kind === 'type' ? (editing.item?.code ?? '') : '');
  const [active, setActive] = useState(item?.active ?? true);
  const base = editing.kind === 'scope' ? '/catalog/scopes' : '/catalog/deliverable-types';
  const save = useMutation({
    mutationFn: () => {
      if (item) return api.patch(`${base}/${item.id}`, { name, active });
      return api.post(base, editing.kind === 'scope' ? { name } : { name, code });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['catalog'] });
      await qc.invalidateQueries({ queryKey: ['lookups'] });
      toast('Cadastro salvo.');
      onClose();
    },
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  const label = editing.kind === 'scope' ? 'escopo' : 'tipo de documento';
  return (
    <FormDialog
      title={item ? `Editar ${label}` : `Novo ${label}`}
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.isError && !fe ? save.error : null}
      submitLabel="Salvar"
      submitDisabled={!name || (editing.kind === 'type' && !item && !code)}
      maxWidth={480}
    >
      {editing.kind === 'type' && (
        <TextInput
          label="Código"
          value={code}
          onValueChange={(v) => setCode(v.toUpperCase())}
          error={fieldError(fe, 'code')}
          help={item ? 'O código não muda: ele está no nome dos arquivos já enviados.' : 'Vai no nome padrão dos arquivos (SIGLA_CÓDIGO_REV00).'}
          disabled={Boolean(item)}
        />
      )}
      <TextInput label="Nome" value={name} onValueChange={setName} error={fieldError(fe, 'name')} autoFocus />
      {item && (
        <CheckLine checked={active} onChange={setActive}>
          Ativo (inativos deixam de aparecer para novos projetos e importações)
        </CheckLine>
      )}
    </FormDialog>
  );
}

function HolidaysPanel() {
  const qc = useQueryClient();
  const { canEdit } = useArea();
  const holidays = useQuery({
    queryKey: ['catalog', 'holidays'],
    queryFn: () => api.get<{ items: { date: string; name: string }[] }>('/catalog/holidays'),
  });
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const add = useMutation({
    mutationFn: () => api.put('/catalog/holidays', { date, name }),
    onSuccess: async () => {
      setDate('');
      setName('');
      await qc.invalidateQueries({ queryKey: ['catalog', 'holidays'] });
    },
  });
  const remove = useMutation({
    mutationFn: (d: string) => api.delete(`/catalog/holidays/${d}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['catalog', 'holidays'] }),
  });
  const years = [...new Set((holidays.data?.items ?? []).map((h) => h.date.slice(0, 4)))].sort();
  const shown = (holidays.data?.items ?? []).filter((h) => h.date.startsWith(year));
  return (
    <Panel>
      <PanelHead title="Feriados" subtitle="Não contam como dia útil no SLA. Os nacionais já vêm cadastrados; inclua os estaduais e municipais que valem para a equipe." />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
          {years.map((y) => (
            <Button key={y} size="small" variant={y === year ? 'contained' : 'outline'} onClick={() => setYear(y)}>
              {y}
            </Button>
          ))}
        </Box>
        {holidays.isPending ? (
          <LoadingBlock />
        ) : holidays.isError ? (
          <ErrorBlock error={holidays.error} onRetry={() => holidays.refetch()} />
        ) : (
          <Box>
            {shown.map((h) => (
              <Box
                key={h.date}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.5,
                  py: 0.75,
                  borderBottom: `1px solid ${tokens.lineSoft}`,
                }}
              >
                <Box
                  sx={{
                    width: 96,
                    fontVariantNumeric: 'tabular-nums',
                    fontSize: 13,
                    color: tokens.muted,
                  }}
                >
                  {formatDay(h.date)}
                </Box>
                <Box sx={{ flex: 1, fontSize: 14 }}>{h.name}</Box>
                {canEdit && (
                  <IconButton size="small" aria-label={`Remover feriado ${h.name}`} onClick={() => remove.mutate(h.date)} disabled={remove.isPending}>
                    <Trash2 size={15} />
                  </IconButton>
                )}
              </Box>
            ))}
            {!shown.length && <Box sx={{ fontSize: 13, color: tokens.muted }}>Nenhum feriado em {year}.</Box>}
          </Box>
        )}
        {canEdit && (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '150px 1fr auto' },
              gap: 1.25,
              alignItems: 'flex-end',
            }}
          >
            <TextInput label="Data" type="date" value={date} onValueChange={setDate} />
            <TextInput label="Nome" value={name} onValueChange={setName} />
            <Button variant="outline" startIcon={<Plus />} disabled={!date || name.trim().length < 2 || add.isPending} onClick={() => add.mutate()}>
              Incluir
            </Button>
          </Box>
        )}
        {(add.isError || remove.isError) && <Note tone="red">{errorMessage(add.error ?? remove.error)}</Note>}
      </PanelBody>
    </Panel>
  );
}

interface Settings {
  allowedExtensions: string[];
  deadlineWarningDays: number;
  dailyDigestEnabled: boolean;
}

function SettingsPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const { canEdit } = useArea();
  const settings = useQuery({
    queryKey: ['catalog', 'settings'],
    queryFn: () => api.get<Settings>('/catalog/settings'),
  });
  if (settings.isPending) return <LoadingBlock />;
  if (settings.isError) return <ErrorBlock error={settings.error} onRetry={() => settings.refetch()} />;
  if (!canEdit) {
    const s = settings.data;
    return (
      <Panel>
        <PanelHead title="Configurações gerais" />
        <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Between label="Extensões aceitas nos envios" value={s.allowedExtensions.join(', ')} />
          <Between label="Aviso de prazo vencendo" value={s.deadlineWarningDays === 0 ? 'No dia do prazo' : `${s.deadlineWarningDays} dia(s) antes`} />
          <Between label="Resumo diário por e-mail" value={s.dailyDigestEnabled ? 'Ligado' : 'Desligado'} />
        </PanelBody>
      </Panel>
    );
  }
  return (
    <SettingsForm
      initial={settings.data}
      onSaved={async (s) => {
        qc.setQueryData(['catalog', 'settings'], s);
        toast('Configurações salvas.');
      }}
    />
  );
}

function SettingsForm({ initial, onSaved }: { initial: Settings; onSaved: (s: Settings) => Promise<void> }) {
  const [extensions, setExtensions] = useState(initial.allowedExtensions.join(', '));
  const [warning, setWarning] = useState(String(initial.deadlineWarningDays));
  const [digest, setDigest] = useState(initial.dailyDigestEnabled);
  const save = useMutation({
    mutationFn: () =>
      api.patch<Settings>('/catalog/settings', {
        allowedExtensions: extensions.split(/[\s,;]+/).filter(Boolean),
        deadlineWarningDays: Number(warning),
        dailyDigestEnabled: digest,
      }),
    onSuccess: onSaved,
  });
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;
  return (
    <Panel>
      <PanelHead title="Configurações gerais" />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <TextInput
          label="Extensões aceitas nos envios"
          value={extensions}
          onValueChange={setExtensions}
          help="Separadas por vírgula, sem ponto. Ex.: xlsx, pdf, dwg, zip"
          error={fieldError(fe, 'allowedExtensions')}
        />
        <TextInput
          label="Avisar prazo vencendo com quantos dias de antecedência"
          type="number"
          value={warning}
          onValueChange={setWarning}
          inputProps={{ min: 0, max: 30 }}
          help="0 avisa só no dia do prazo."
          error={fieldError(fe, 'deadlineWarningDays')}
        />
        <CheckLine checked={digest} onChange={setDigest}>
          Enviar o resumo diário por e-mail
        </CheckLine>
        <Note tone="info">
          Toda manhã, cada executor recebe a lista das tarefas dele que estão atrasadas ou vencendo nesse prazo (site, documento, projeto e data), além
          das devoluções e pendências. Os administradores recebem o total de entregas aguardando revisão, atrasos e pendências. Ninguém recebe
          resumo vazio.
        </Note>
        {save.isError && !fe && <Note tone="red">{errorMessage(save.error)}</Note>}
        <ActionBar sx={{ pt: 0 }}>
          <Button variant="cta" onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? 'Salvando' : 'Salvar configurações'}
          </Button>
        </ActionBar>
      </PanelBody>
    </Panel>
  );
}

export default function CatalogPage() {
  // The PMO reads the lists; creating and editing are the admin's.
  const { canEdit } = useArea();
  const scopes = useScopes();
  const types = useDeliverableTypes();
  const [editing, setEditing] = useState<Editing | null>(null);

  const scopeColumns: Column<CatalogItem>[] = [
    { key: 'name', header: 'Escopo', primary: true, render: (s) => s.name },
    {
      key: 'status',
      header: 'Situação',
      render: (s) => <StatusChip label={s.active ? 'Ativo' : 'Inativo'} tone={s.active ? 'green' : 'neutral'} />,
    },
    {
      key: 'edit',
      header: '',
      align: 'right',
      render: (s) => (
        <IconButton size="small" aria-label={`Editar ${s.name}`} onClick={() => setEditing({ kind: 'scope', item: s })}>
          <Pencil size={15} />
        </IconButton>
      ),
    },
  ];
  const typeColumns: Column<DeliverableTypeItem>[] = [
    { key: 'name', header: 'Documento', primary: true, render: (t) => t.name },
    {
      key: 'code',
      header: 'Código',
      render: (t) => (
        <Box component="code" sx={{ fontSize: 12.5 }}>
          {t.code}
        </Box>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (t) => <StatusChip label={t.active ? 'Ativo' : 'Inativo'} tone={t.active ? 'green' : 'neutral'} />,
    },
    {
      key: 'edit',
      header: '',
      align: 'right',
      render: (t) => (
        <IconButton size="small" aria-label={`Editar ${t.name}`} onClick={() => setEditing({ kind: 'type', item: t })}>
          <Pencil size={15} />
        </IconButton>
      ),
    },
  ];

  return (
    <>
      <PageHeading eyebrow="Administração" title="Cadastros" subtitle="Listas usadas por todos os projetos: escopos, tipos de documento, feriados e regras gerais." />
      <TwoCol ratio="1fr 1fr">
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2.5,
            minWidth: 0,
          }}
        >
          <Panel>
            <PanelHead
              title="Tipos de documento"
              subtitle="Entram no pipeline de cada projeto."
              actions={
                canEdit && (
                  <Button size="small" variant="outline" startIcon={<Plus />} onClick={() => setEditing({ kind: 'type', item: null })}>
                    Novo
                  </Button>
                )
              }
            />
            {types.isPending ? (
              <LoadingBlock />
            ) : types.isError ? (
              <ErrorBlock error={types.error} />
            ) : (
              <DataTable ariaLabel="Tipos de documento" columns={typeColumns.filter((c) => canEdit || c.key !== 'edit')} rows={types.data.items} rowKey={(t) => t.id} />
            )}
          </Panel>
          <Panel>
            <PanelHead
              title="Escopos"
              subtitle="Tipo de trabalho de cada site, usado na importação e nos filtros."
              actions={
                canEdit && (
                  <Button size="small" variant="outline" startIcon={<Plus />} onClick={() => setEditing({ kind: 'scope', item: null })}>
                    Novo
                  </Button>
                )
              }
            />
            {scopes.isPending ? (
              <LoadingBlock />
            ) : scopes.isError ? (
              <ErrorBlock error={scopes.error} />
            ) : (
              <DataTable ariaLabel="Escopos" columns={scopeColumns.filter((c) => canEdit || c.key !== 'edit')} rows={scopes.data.items} rowKey={(s) => s.id} />
            )}
          </Panel>
          <SettingsPanel />
        </Box>
        <HolidaysPanel />
      </TwoCol>
      {editing && <CatalogDialog editing={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
