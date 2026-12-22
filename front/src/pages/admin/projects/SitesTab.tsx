import { Box, Button, InputAdornment, OutlinedInput } from '@mui/material';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChartColumnBig, CheckCheck, FileSpreadsheet, ListChecks, PackageCheck, PackageX, Plus, Search, Target, Trash2, Unlock, UserRound, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';

import { useArea } from '@/context/area';
import type { SignalTarget } from '@/features/email-signal/api';
import { AssignedNote } from '@/features/email-signal/EmailSignalDialog';
import { ExecutiveProjectMark } from '@/features/pmo/ExecutiveProjectMark';
import { EXECUTIVE_LABEL, EXECUTIVE_STATUSES } from '@/features/pmo/types';
import { useLookups, useScopes } from '@/features/projects/queries';
import { exportSites } from '@/features/projects/sitesExport';
import {
  DONE_STATES,
  FLOW_LABEL,
  type FlowStatus,
  type PipelineItem,
  type SiteActivity,
  type SiteRow,
  type SitesPage,
  STATE_LABEL,
  STATE_ORDER,
  STATE_TONE,
  stageOptions,
} from '@/features/projects/types';
import { formatDay, formatInt, formatMonth, plural, todayLocal } from '@/lib/format';
import { api } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, SelectInput, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { Panel } from '@/shared/ui/Layout';
import { Pager } from '@/shared/ui/Pager';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { chipTones, tokens } from '@/theme/tokens';

import type { ProjectOutletContext } from './ProjectLayout';
import { SiteFormDialog } from './SiteFormDialog';

const FILTER_KEYS = [
  'search',
  'targetId',
  'scopeId',
  'uf',
  'region',
  'stage',
  'partnerId',
  'state',
  'projectDeliverableId',
  'overdue',
  'packageReady',
  'executiveProject',
] as const;

function isOverdue(a: SiteActivity) {
  const due = a.dueDate;
  return Boolean(due && due < todayLocal() && a.state !== 'BLOCKED' && a.state !== 'ON_HOLD' && a.state !== 'PENDING' && !DONE_STATES.includes(a.state));
}

/** One deliverable of a site: state, company and due date. */
export function ActivityCell({ activity }: { activity?: SiteActivity }) {
  if (!activity) return <span>—</span>;
  const due = activity.dueDate;
  const late = isOverdue(activity);
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 0.5,
        alignItems: { xs: 'flex-end', sm: 'flex-start' },
      }}
    >
      <Box
        sx={{
          display: 'flex',
          gap: 0.5,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <StatusChip label={STATE_LABEL[activity.state]} tone={STATE_TONE[activity.state]} />
        {activity.reworkSource && <StatusChip label={activity.reworkSource === 'CLIENT' ? 'Devolvido' : 'Reprovado'} tone="red" />}
      </Box>
      <Box sx={{ fontSize: 12, color: tokens.muted, lineHeight: 1.35 }}>
        {activity.partner?.name ?? (
          <Box component="span" sx={{ color: chipTones.yellow.fg }}>
            Sem executor
          </Box>
        )}
        {due && (
          <Box
            component="span"
            sx={{
              display: 'block',
              color: late ? tokens.danger : undefined,
              fontWeight: late ? 600 : undefined,
            }}
          >
            {late ? 'Atrasado · ' : 'Prazo '}
            {formatDay(due)}
          </Box>
        )}
      </Box>
    </Box>
  );
}

type BulkKind = 'SET_TARGET' | 'ASSIGN_PARTNER' | 'SET_DATES' | 'SET_FLOW' | 'RELEASE_DELIVERY' | 'PACKAGE_READY' | 'PACKAGE_NOT_READY' | 'DELETE';

interface Assigned {
  name: string;
  target: SignalTarget;
}

function BulkDialog({
  kind,
  projectId,
  siteIds,
  pipeline,
  targets,
  onClose,
  onDone,
}: {
  kind: BulkKind;
  projectId: string;
  siteIds: string[];
  pipeline: PipelineItem[];
  targets: { id: string; month: string }[];
  onClose: () => void;
  /** `assigned`: the executor just given these sites (offers the e-mail of the demand). */
  onDone: (assigned?: Assigned) => void;
}) {
  const toast = useToast();
  const lookups = useLookups();
  const [targetId, setTargetId] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [deliverable, setDeliverable] = useState('');
  const [plannedDate, setPlannedDate] = useState('');
  const [replannedDate, setReplannedDate] = useState('');
  const [setPlanned, setSetPlanned] = useState(true);
  const [setReplanned, setSetReplanned] = useState(false);
  const [flowStatus, setFlowStatus] = useState<FlowStatus>('PRE_COMPLETED');

  const run = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        projectId,
        siteIds,
        action: kind,
      };
      if (kind === 'SET_TARGET') body.targetId = targetId === 'none' ? null : targetId;
      if (kind === 'ASSIGN_PARTNER') {
        body.partnerId = partnerId === 'none' ? null : partnerId;
        body.projectDeliverableId = deliverable || null;
      }
      if (kind === 'SET_FLOW') {
        body.projectDeliverableId = deliverable;
        body.flowStatus = flowStatus;
      }
      if (kind === 'RELEASE_DELIVERY') body.projectDeliverableId = deliverable;
      if (kind === 'SET_DATES') {
        body.projectDeliverableId = deliverable || null;
        if (setPlanned) body.plannedDate = plannedDate || null;
        if (setReplanned) body.replannedDate = replannedDate || null;
      }
      return api.post<{ updated: number; skipped?: number }>('/sites/bulk', body);
    },
    onSuccess: (res) => {
      const why = kind === 'SET_FLOW' ? 'já tiveram entrega ou já estavam assim' : kind === 'RELEASE_DELIVERY' ? 'já liberados, já entregues ou à espera da aprovação do cliente' : 'já em produção ou entregues';
      const skipped = res.skipped ? ` ${plural(res.skipped, 'item ficou de fora', 'itens ficaram de fora')} (${why}).` : '';
      toast(`${plural(res.updated, 'registro atualizado', 'registros atualizados')}.${skipped}`);
      const to = kind === 'ASSIGN_PARTNER' && partnerId !== 'none' && res.updated ? lookups.data?.partners?.find((p) => p.id === partnerId) : undefined;
      onDone(to ? { name: to.name, target: { partnerId: to.id, siteIds, projectDeliverableId: deliverable || null } } : undefined);
    },
  });

  const count = plural(siteIds.length, 'site selecionado', 'sites selecionados');
  const deliverableOptions = [{ value: '', label: 'Todos os documentos do site' }, ...pipeline.map((p) => ({ value: p.id, label: p.name }))];
  const stepOptions = pipeline.map((p) => ({ value: p.id, label: p.name }));

  if (kind === 'DELETE' || kind === 'PACKAGE_READY' || kind === 'PACKAGE_NOT_READY') {
    const copy = {
      DELETE: {
        title: 'Excluir sites?',
        body: `${count}. Só são excluídos os sites sem nenhum documento em produção; os demais ficam como estão. O histórico é mantido.`,
        label: 'Excluir',
        danger: true,
      },
      PACKAGE_READY: {
        title: 'Marcar pacote de entrada como pronto?',
        body: `${count}. O primeiro documento de cada site fica disponível para o executor e o prazo de SLA começa a contar.`,
        label: 'Marcar como pronto',
        danger: false,
      },
      PACKAGE_NOT_READY: {
        title: 'Voltar pacote de entrada para pendente?',
        body: `${count}. Documentos ainda não iniciados voltam a esperar o pacote e o SLA recomeça quando ele ficar pronto.`,
        label: 'Voltar para pendente',
        danger: false,
      },
    }[kind];
    return (
      <ConfirmDialog
        open
        title={copy.title}
        confirmLabel={copy.label}
        danger={copy.danger}
        busy={run.isPending}
        error={run.isError ? run.error : null}
        onConfirm={() => run.mutate()}
        onClose={onClose}
      >
        {copy.body}
      </ConfirmDialog>
    );
  }

  return (
    <FormDialog
      title={
        {
          SET_TARGET: 'Definir meta',
          ASSIGN_PARTNER: 'Atribuir executor',
          SET_DATES: 'Datas planejadas',
          SET_FLOW: 'Fluxo dos sites',
          RELEASE_DELIVERY: 'Liberar entrega',
        }[kind]
      }
      subtitle={count}
      onClose={onClose}
      onSubmit={() => run.mutate()}
      busy={run.isPending}
      error={run.isError ? run.error : null}
      submitLabel="Aplicar"
      submitDisabled={
        (kind === 'SET_TARGET' && !targetId) ||
        (kind === 'ASSIGN_PARTNER' && !partnerId) ||
        (kind === 'SET_DATES' && !setPlanned && !setReplanned) ||
        ((kind === 'SET_FLOW' || kind === 'RELEASE_DELIVERY') && !deliverable)
      }
    >
      {kind === 'SET_TARGET' && (
        <SelectInput
          label="Meta (mês)"
          value={targetId}
          placeholder="Escolha a meta"
          options={[
            { value: 'none', label: 'Sem meta' },
            ...targets.map((t) => ({
              value: t.id,
              label: formatMonth(t.month, true),
            })),
          ]}
          onValueChange={setTargetId}
          help="Não encontrou o mês? Cadastre a meta na aba Configuração."
        />
      )}
      {kind === 'ASSIGN_PARTNER' && (
        <>
          <SelectInput
            label="Executor"
            value={partnerId}
            placeholder="Escolha o executor"
            options={[{ value: 'none', label: 'Remover executor' }, ...(lookups.data?.partners ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: p.name }))]}
            onValueChange={setPartnerId}
          />
          <SelectInput label="Documento" value={deliverable} options={deliverableOptions} onValueChange={setDeliverable} />
          <Note>Documentos já entregues ou em revisão mantêm o executor atual.</Note>
        </>
      )}
      {kind === 'SET_FLOW' && (
        <>
          <SelectInput label="Etapa" value={deliverable} placeholder="Escolha a etapa" options={stepOptions} onValueChange={setDeliverable} />
          <SelectInput
            label="Situação"
            value={flowStatus}
            options={(Object.keys(FLOW_LABEL) as FlowStatus[]).map((k) => ({ value: k, label: FLOW_LABEL[k] }))}
            onValueChange={(v) => setFlowStatus(v as FlowStatus)}
          />
          <Note>Etapa já concluída libera a próxima; etapa que não se aplica sai do fluxo do site. Etapas que já tiveram entrega não mudam.</Note>
        </>
      )}
      {kind === 'RELEASE_DELIVERY' && (
        <>
          <SelectInput label="Etapa" value={deliverable} placeholder="Escolha a etapa" options={stepOptions} onValueChange={setDeliverable} />
          <Note>O executor pode entregar essa etapa mesmo antes da aprovação da anterior. Em projeto que espera a aprovação do cliente, nada é liberado à mão. O prazo de SLA começa a contar agora (com o pacote de entrada pronto).</Note>
        </>
      )}
      {kind === 'SET_DATES' && (
        <>
          <SelectInput label="Documento" value={deliverable} options={deliverableOptions} onValueChange={setDeliverable} />
          <CheckLine checked={setPlanned} onChange={setSetPlanned}>
            Alterar a data planejada
          </CheckLine>
          {setPlanned && <TextInput label="Data planejada" type="date" value={plannedDate} onValueChange={setPlannedDate} help="Deixe vazio para limpar." />}
          <CheckLine checked={setReplanned} onChange={setSetReplanned}>
            Alterar a data replanejada
          </CheckLine>
          {setReplanned && <TextInput label="Data replanejada" type="date" value={replannedDate} onValueChange={setReplannedDate} help="Deixe vazio para limpar." />}
        </>
      )}
    </FormDialog>
  );
}

export default function SitesTab() {
  const { project } = useOutletContext<ProjectOutletContext>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { base, canEdit } = useArea();
  const qc = useQueryClient();
  const lookups = useLookups();
  const scopes = useScopes();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<BulkKind | null>(null);
  const [assigned, setAssigned] = useState<Assigned | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState(params.get('search') ?? '');

  const filters = useMemo(() => {
    const out: Record<string, string> = {};
    for (const k of FILTER_KEYS) {
      const v = params.get(k);
      if (v) out[k] = v;
    }
    return out;
  }, [params]);
  const page = Number(params.get('page') ?? 1);

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setParams(next, { replace: true });
    setSelected(new Set());
  };
  const setPage = (p: number) => {
    const next = new URLSearchParams(params);
    if (p > 1) next.set('page', String(p));
    else next.delete('page');
    setParams(next, { replace: true });
  };

  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('search') ?? '') !== search.trim()) setFilter('search', search.trim());
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = {
    projectId: project.id,
    ...filters,
    page: String(page),
    pageSize: '50',
  };
  const sites = useQuery({
    queryKey: ['sites', project.id, query],
    queryFn: () => api.get<SitesPage>('/sites', query),
    placeholderData: keepPreviousData,
  });

  const selectAll = useMutation({
    mutationFn: () =>
      api.get<{ ids: string[] }>('/sites/ids', {
        projectId: project.id,
        ...filters,
      }),
    onSuccess: (res) => setSelected(new Set(res.ids)),
  });

  const pipeline = sites.data?.pipeline ?? project.pipeline;
  const columns: Column<SiteRow>[] = [
    {
      key: 'site',
      header: 'Site',
      primary: true,
      render: (s) => <CellTitle title={`${s.siteCode} · ${s.clientCode}`} sub={[s.name, s.city ? `${s.city}/${s.uf}` : s.uf].filter(Boolean).join(' — ')} />,
    },
    {
      key: 'scope',
      header: 'Escopo',
      hideOnMobile: true,
      render: (s) => s.scope?.name ?? '—',
    },
    {
      key: 'target',
      header: 'Meta',
      render: (s) => (s.target ? formatMonth(s.target.month) : '—'),
    },
    {
      key: 'stage',
      header: 'Etapa',
      render: (s) => (
        <StatusChip label={s.stageLabel} tone={s.stage === 'CLIENT_APPROVED' ? 'green' : s.stage === 'SENT_TO_CLIENT' ? 'lime' : s.stage === 'DEMAND' ? 'neutral' : 'blue'} />
      ),
    },
    {
      key: 'executive',
      header: 'Projeto executivo',
      render: (s) =>
        s.pmo ? (
          <ExecutiveProjectMark id={s.pmo.id} pmts={s.clientCode} nextStep={s.pmo.nextStep} value={s.pmo.executiveProject} />
        ) : (
          <Box component="span" title="Site sem PMTS na planilha do PMO" sx={{ color: tokens.muted }}>
            —
          </Box>
        ),
    },
    ...pipeline.map<Column<SiteRow>>((d) => ({
      key: d.id,
      header: d.name,
      render: (s) => <ActivityCell activity={s.activities.find((a) => a.projectDeliverableId === d.id)} />,
    })),
  ];

  const targets = project.targets;
  const hasFilters = Object.keys(filters).length > 0;
  const onExport = () => {
    const label = (options: { value: string; label: string }[], v?: string) => (v ? (options.find((o) => o.value === v)?.label ?? v) : '');
    const partner = filters.partnerId === 'none' ? 'Sem executor' : label((lookups.data?.partners ?? []).map((p) => ({ value: p.id, label: p.name })), filters.partnerId);
    return exportSites({
      projectId: project.id,
      projectName: project.name,
      query: filters,
      pipeline,
      filters: [
        ['Busca', filters.search ?? ''],
        ['Meta', filters.targetId === 'none' ? 'Sem meta' : label(targets.map((t) => ({ value: t.id, label: formatMonth(t.month) })), filters.targetId)],
        ['Etapa', label(stageOptions(pipeline), filters.stage)],
        ['Escopo', label((scopes.data?.items ?? []).map((x) => ({ value: x.id, label: x.name })), filters.scopeId)],
        ['UF', filters.uf ?? ''],
        ['Região', filters.region ?? ''],
        ['Executor', partner],
        ['Situação do documento', filters.state ? STATE_LABEL[filters.state as keyof typeof STATE_LABEL] : ''],
        ['Documento', label(pipeline.map((p) => ({ value: p.id, label: p.name })), filters.projectDeliverableId)],
        ['Pacote de entrada', filters.packageReady === 'true' ? 'Pronto' : filters.packageReady === 'false' ? 'Pendente' : ''],
        ['Projeto executivo', filters.executiveProject ? EXECUTIVE_LABEL[filters.executiveProject as keyof typeof EXECUTIVE_LABEL] : ''],
        ['Só atrasados', filters.overdue ? 'Sim' : ''],
      ],
    });
  };
  const refresh = async () => {
    setBulk(null);
    setSelected(new Set());
    await qc.invalidateQueries({ queryKey: ['sites', project.id] });
    await qc.invalidateQueries({ queryKey: ['projects'] });
  };

  return (
    <>
      <Panel sx={{ mb: 2 }}>
        <Box
          sx={{
            p: 2,
            display: 'grid',
            gap: 1.5,
            gridTemplateColumns: {
              xs: '1fr 1fr',
              md: 'repeat(4, minmax(0, 1fr))',
              lg: 'repeat(6, minmax(0, 1fr))',
            },
          }}
        >
          <Box sx={{ gridColumn: { xs: '1 / -1', md: 'span 2' } }}>
            <OutlinedInput
              fullWidth
              placeholder="Buscar por código, sigla, nome ou cidade"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              inputProps={{ 'aria-label': 'Buscar sites' }}
              startAdornment={
                <InputAdornment position="start">
                  <Search size={16} />
                </InputAdornment>
              }
            />
          </Box>
          <SelectInput
            label="Meta"
            value={filters.targetId ?? ''}
            onValueChange={(v) => setFilter('targetId', v)}
            options={[
              { value: '', label: 'Todas' },
              { value: 'none', label: 'Sem meta' },
              ...targets.map((t) => ({
                value: t.id,
                label: formatMonth(t.month),
              })),
            ]}
          />
          <SelectInput
            label="Etapa"
            value={filters.stage ?? ''}
            onValueChange={(v) => setFilter('stage', v)}
            options={[{ value: '', label: 'Todas' }, ...stageOptions(pipeline)]}
          />
          <SelectInput
            label="Escopo"
            value={filters.scopeId ?? ''}
            onValueChange={(v) => setFilter('scopeId', v)}
            options={[
              { value: '', label: 'Todos' },
              ...(scopes.data?.items ?? []).map((s) => ({
                value: s.id,
                label: s.name,
              })),
            ]}
          />
          <SelectInput
            label="UF"
            value={filters.uf ?? ''}
            onValueChange={(v) => setFilter('uf', v)}
            options={[{ value: '', label: 'Todas' }, ...(lookups.data?.ufs ?? []).map((u) => ({ value: u, label: u }))]}
          />
          <SelectInput
            label="Região"
            value={filters.region ?? ''}
            onValueChange={(v) => setFilter('region', v)}
            options={[
              { value: '', label: 'Todas' },
              ...(lookups.data?.regions ?? []).map((r) => ({
                value: r,
                label: r,
              })),
            ]}
          />
          <SelectInput
            label="Executor"
            value={filters.partnerId ?? ''}
            onValueChange={(v) => setFilter('partnerId', v)}
            options={[
              { value: '', label: 'Todos' },
              { value: 'none', label: 'Sem executor' },
              ...(lookups.data?.partners ?? []).map((p) => ({
                value: p.id,
                label: p.name,
              })),
            ]}
          />
          <SelectInput
            label="Situação do documento"
            value={filters.state ?? ''}
            onValueChange={(v) => setFilter('state', v)}
            options={[{ value: '', label: 'Todas' }, ...STATE_ORDER.map((s) => ({ value: s, label: STATE_LABEL[s] }))]}
          />
          <SelectInput
            label="Documento"
            value={filters.projectDeliverableId ?? ''}
            onValueChange={(v) => setFilter('projectDeliverableId', v)}
            options={[{ value: '', label: 'Qualquer' }, ...pipeline.map((p) => ({ value: p.id, label: p.name }))]}
          />
          <SelectInput
            label="Pacote de entrada"
            value={filters.packageReady ?? ''}
            onValueChange={(v) => setFilter('packageReady', v)}
            options={[
              { value: '', label: 'Todos' },
              { value: 'true', label: 'Pronto' },
              { value: 'false', label: 'Pendente' },
            ]}
          />
          <SelectInput
            label="Projeto executivo"
            value={filters.executiveProject ?? ''}
            onValueChange={(v) => setFilter('executiveProject', v)}
            options={[{ value: '', label: 'Todos' }, ...EXECUTIVE_STATUSES.map((s) => ({ value: s, label: EXECUTIVE_LABEL[s] }))]}
          />
          <Box
            sx={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: 1,
              gridColumn: { xs: '1 / -1', md: 'auto' },
            }}
          >
            <Button variant={filters.overdue ? 'contained' : 'outline'} onClick={() => setFilter('overdue', filters.overdue ? '' : 'true')} sx={{ flex: 1 }}>
              Só atrasados
            </Button>
          </Box>
        </Box>
        <Box sx={{ px: 2, pb: 1.5, display: 'flex', alignItems: 'center', gap: 1 }}>
          {hasFilters && (
            <Button
              variant="link"
              startIcon={<X size={14} />}
              onClick={() => {
                setSearch('');
                setParams(new URLSearchParams(), { replace: true });
                setSelected(new Set());
              }}
            >
              Limpar filtros
            </Button>
          )}
          <Box sx={{ flex: 1 }} />
          <ExportButton disabled={!sites.data?.total} onExport={onExport} />
        </Box>
      </Panel>

      {canEdit && assigned && <AssignedNote name={assigned.name} target={assigned.target} onDismiss={() => setAssigned(null)} />}
      {/* Selection, bulk actions and imports change the project: not for the PMO (read-only). */}
      {canEdit && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1.5,
            flexWrap: 'wrap',
            mb: 1.5,
            minHeight: 40,
          }}
        >
          {selected.size > 0 ? (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                flexWrap: 'wrap',
              }}
            >
              <Box component="strong" sx={{ fontSize: 14, mr: 0.5 }}>
                {plural(selected.size, 'selecionado', 'selecionados')}
              </Box>
              {sites.data && selected.size < sites.data.total && (
                <Button variant="link" onClick={() => selectAll.mutate()} disabled={selectAll.isPending}>
                  Selecionar os {formatInt(sites.data.total)} filtrados
                </Button>
              )}
              <Button size="small" variant="outline" startIcon={<Target size={15} />} onClick={() => setBulk('SET_TARGET')}>
                Meta
              </Button>
              <Button size="small" variant="outline" startIcon={<UserRound size={15} />} onClick={() => setBulk('ASSIGN_PARTNER')}>
                Executor
              </Button>
              <Button size="small" variant="outline" startIcon={<CalendarDays size={15} />} onClick={() => setBulk('SET_DATES')}>
                Datas
              </Button>
              <Button size="small" variant="outline" startIcon={<ListChecks size={15} />} onClick={() => setBulk('SET_FLOW')}>
                Fluxo
              </Button>
              <Button size="small" variant="outline" startIcon={<Unlock size={15} />} onClick={() => setBulk('RELEASE_DELIVERY')}>
                Liberar entrega
              </Button>
              <Button size="small" variant="outline" startIcon={<PackageCheck size={15} />} onClick={() => setBulk('PACKAGE_READY')}>
                Pacote pronto
              </Button>
              <Button size="small" variant="outline" startIcon={<PackageX size={15} />} onClick={() => setBulk('PACKAGE_NOT_READY')}>
                Pacote pendente
              </Button>
              <Button size="small" variant="outline" startIcon={<Trash2 size={15} />} onClick={() => setBulk('DELETE')} sx={{ color: tokens.danger }}>
                Excluir
              </Button>
              <Button size="small" variant="link" onClick={() => setSelected(new Set())}>
                Limpar seleção
              </Button>
            </Box>
          ) : (
            <Box
              sx={{
                fontSize: 13,
                color: tokens.muted,
                display: 'flex',
                alignItems: 'center',
                gap: 0.75,
              }}
            >
              <CheckCheck size={15} /> Marque sites para definir meta, executor, datas ou pacote em massa.
            </Box>
          )}
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="cta" startIcon={<FileSpreadsheet />} onClick={() => navigate('importar')}>
              Importar planilha
            </Button>
            <Button variant="outline" startIcon={<ChartColumnBig />} onClick={() => navigate('pmo')}>
              Importar do Painel PMO
            </Button>
            <Button variant="outline" startIcon={<Plus />} onClick={() => setCreating(true)}>
              Novo site
            </Button>
          </Box>
        </Box>
      )}

      {sites.isPending ? (
        <LoadingBlock />
      ) : sites.isError ? (
        <ErrorBlock error={sites.error} onRetry={() => sites.refetch()} />
      ) : (
        <Panel
          sx={{
            opacity: sites.isFetching ? 0.75 : 1,
            transition: 'opacity .15s',
          }}
        >
          <DataTable
            ariaLabel="Sites do projeto"
            columns={columns}
            rows={sites.data.items}
            rowKey={(s) => s.id}
            onRowClick={(s) => navigate(`${base}/sites/${s.id}`)}
            selection={canEdit ? { selected, onChange: setSelected } : undefined}
            empty={
              hasFilters ? (
                <EmptyState title="Nenhum site com esses filtros" />
              ) : (
                <EmptyState
                  title="Este projeto ainda não tem sites"
                  action={
                    canEdit && (
                      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
                        <Button variant="cta" onClick={() => navigate('importar')}>
                          Importar planilha de demanda
                        </Button>
                        <Button variant="outline" onClick={() => navigate('pmo')}>
                          Importar do Painel PMO
                        </Button>
                      </Box>
                    )
                  }
                >
                  {canEdit
                    ? 'Importe a planilha do cliente, traga os PMTS do Painel PMO ou cadastre um site de cada vez.'
                    : 'Os sites aparecem aqui quando o admin importar a demanda do cliente.'}
                </EmptyState>
              )
            }
          />
          {sites.data.total > 0 && <Pager page={page} pageSize={sites.data.pageSize} total={sites.data.total} onPage={setPage} />}
        </Panel>
      )}

      {bulk && (
        <BulkDialog kind={bulk} projectId={project.id} siteIds={[...selected]} pipeline={pipeline} targets={targets} onClose={() => setBulk(null)}
          onDone={(a) => {
            setAssigned(a ?? null);
            void refresh();
          }}
        />
      )}
      {creating && <SiteFormDialog project={project} onClose={() => setCreating(false)} />}
    </>
  );
}
