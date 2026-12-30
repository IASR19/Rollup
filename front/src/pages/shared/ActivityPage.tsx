import { Box, Button, Tooltip } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, OctagonPause, Pencil, Unlock } from 'lucide-react';
import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';

import { useArea } from '@/context/area';
import { useAuth } from '@/context/AuthContext';
import { AiReviewPanel } from '@/features/ai-review/AiReviewPanel';
import { aiReviewBlockMessage, aiReviewBlocksDelivery } from '@/features/ai-review/format';
import { CommentsPanel } from '@/features/activities/CommentsPanel';
import { FileList, UploadBox } from '@/features/activities/FileList';
import { PackageUploader, PackageView } from '@/features/activities/InputPackage';
import { OpenPendencyDialog, PendencyList, ResolvePendencyDialog } from '@/features/activities/PendencyDialogs';
import { activityKeys, useActivity, useSetColumn } from '@/features/activities/queries';
import { PreviousFiles } from '@/features/activities/PreviousFiles';
import { SiteTimeline } from '@/features/activities/SiteTimeline';
import { TransitionDialog } from '@/features/activities/TransitionDialog';
import { EmailSignalButton } from '@/features/email-signal/EmailSignalDialog';
import { ACTION_LABEL, type ActivityDetail, type ActivityHistoryItem, type FileItem, type TransitionAction } from '@/features/activities/types';
import { ColumnEntryDialog } from '@/features/board/ColumnEntryDialog';
import { useLookups } from '@/features/projects/queries';
import { ScopeDetail } from '@/features/projects/ScopeDetail';
import { FLOW_LABEL, type FlowStatus, flowStatusOf, OPEN_STATES, revisionLabel, STATE_LABEL, STATE_TONE } from '@/features/projects/types';
import { formatDateTime, formatDay, plural } from '@/lib/format';
import { api, errorMessage } from '@/shared/api/client';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { SelectInput, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { Between, PageHeading, Panel, PanelBody, PanelHead, TwoCol } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

/** "Entrou em X" (with what was filled in) or "Saiu de X". */
function describeColumn(data: ActivityHistoryItem['data']): string {
  const {
    from,
    to,
    values = [],
  } = (data ?? {}) as {
    from?: { title: string } | null;
    to?: { title: string } | null;
    values?: { label: string; type: string; value: string | boolean }[];
  };
  if (!to) return `Saiu da coluna "${from?.title ?? ''}" do quadro`;
  const filled = values.map((v) => `${v.label}: ${typeof v.value === 'boolean' ? (v.value ? 'sim' : 'não') : v.type === 'DATE' ? formatDay(v.value) : v.value}`);
  return [`Entrou na coluna "${to.title}" do quadro`, ...filled].join(' · ');
}

function describe(e: ActivityHistoryItem): string {
  switch (e.kind) {
    case 'COLUMN':
      return describeColumn(e.data);
    case 'STATE':
      if (e.action === 'PEND') return 'Entrou em Pendência: prazo pausado';
      if (e.action === 'UNPEND') {
        const days = Number(e.data?.businessDays ?? 0);
        return `Pendência resolvida: voltou para ${e.toState ? STATE_LABEL[e.toState] : '—'}${days ? `, com ${plural(days, 'dia útil somado', 'dias úteis somados')} ao prazo` : ', sem mudar o prazo'}`;
      }
      if (e.action === 'AUTO') return e.toState === 'TODO' ? 'Pronta para entrega' : 'Voltou a aguardar a etapa anterior';
      if (e.action === 'REJECT') return `Reprovado na revisão interna (${revisionLabel(e.revision)})`;
      if (e.action === 'CLIENT_RETURN') return `Devolvido pelo cliente (${revisionLabel(e.revision)})`;
      if (e.action === 'RECALL') return 'Entrega resgatada pelo executor para ajustes';
      return `${e.fromState ? STATE_LABEL[e.fromState] : '—'} → ${e.toState ? STATE_LABEL[e.toState] : '—'}${e.data?.source === 'ADMIN_MOVE' ? ' (movida no quadro pela equipe Rollup)' : ''}`;
    case 'ASSIGN':
      return e.data === null ? 'Executor definido' : e.data.to ? 'Executor alterado' : 'Executor removido';
    case 'DATES': {
      if (e.action === 'ACTUAL') {
        const actual = (e.data?.actual as (string | null)[] | undefined) ?? [];
        return actual[1] ? `Data real ajustada para ${formatDay(actual[1])}` : 'Data real removida';
      }
      const planned = (e.data?.planned as (string | null)[] | undefined) ?? [];
      const replanned = (e.data?.replanned as (string | null)[] | undefined) ?? [];
      const parts: string[] = [];
      if (planned[0] !== planned[1]) parts.push(`planejado ${formatDay(planned[1])}`);
      if (replanned[0] !== replanned[1]) parts.push(`replanejado ${formatDay(replanned[1])}`);
      return `Datas: ${parts.join(' · ') || 'alteradas'}`;
    }
    case 'RELEASE':
      return e.action === 'MANUAL' ? 'Entrega liberada pela equipe Rollup' : 'Entrega liberada: etapa anterior concluída';
    case 'FLOW':
      return e.action === 'ACTIVE' ? 'Voltou para o fluxo do site' : e.action === 'PRE_COMPLETED' ? 'Marcada como já concluída (antes do Rollup)' : 'Marcada como não se aplica';
    case 'FORECAST':
      return e.data?.to ? `Previsão de entrega: ${formatDay(e.data.to as string)}` : 'Previsão de entrega removida';
    default:
      return '';
  }
}

function History({ items }: { items: ActivityHistoryItem[] }) {
  if (!items.length) return <EmptyState title="Sem movimentações ainda" />;
  return (
    <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {items.map((e) => (
        <Box
          component="li"
          key={e.id}
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '140px 1fr' },
            gap: { xs: 0.25, sm: 2 },
            py: 1.25,
            borderBottom: `1px solid ${tokens.lineSoft}`,
            '&:last-of-type': { borderBottom: 0 },
          }}
        >
          <Box sx={{ fontSize: 12, color: tokens.muted, fontVariantNumeric: 'tabular-nums' }}>{formatDateTime(e.createdAt)}</Box>
          <Box sx={{ fontSize: 13.5, color: tokens.ink }}>
            {describe(e)}
            {(e.category || e.reason) && (
              <Box sx={{ fontSize: 13, color: tokens.label, mt: 0.25 }}>
                {e.category && <strong>{e.category}: </strong>}
                {e.reason}
              </Box>
            )}
            {typeof e.data?.note === 'string' && (
              <Box sx={{ fontSize: 13, color: tokens.label, mt: 0.25, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>Observação: {e.data.note}</Box>
            )}
            <Box sx={{ fontSize: 12, color: tokens.subtle }}>{e.userName ?? 'Automático'}</Box>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

function ForecastDialog({ activity, onClose }: { activity: ActivityDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [date, setDate] = useState(activity.forecastDate ?? '');
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () => api.put<ActivityDetail>(`/activities/${activity.id}/forecast`, { forecastDate: date || null, note: note || null }),
    onSuccess: async (res) => {
      qc.setQueryData(activityKeys.detail(activity.id), res);
      await qc.invalidateQueries({ queryKey: activityKeys.all });
      toast('Previsão registrada.');
      onClose();
    },
  });
  return (
    <FormDialog
      title="Previsão de entrega"
      subtitle={`Prazo combinado: ${formatDay(activity.dueDate)}. A previsão fica no histórico e aparece para a equipe Rollup.`}
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.error}
      submitLabel="Salvar previsão"
      maxWidth={480}
    >
      <TextInput label="Previsão" type="date" value={date} onValueChange={setDate} help="Deixe em branco para remover a previsão." />
      <TextInput label="Observação (opcional)" value={note} onValueChange={setNote} placeholder="Ex.: equipe em campo até sexta" inputProps={{ maxLength: 500 }} />
    </FormDialog>
  );
}

function PlanningDialog({ activity, onClose }: { activity: ActivityDetail; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [planned, setPlanned] = useState(activity.plannedDate ?? '');
  const [replanned, setReplanned] = useState(activity.replannedDate ?? '');
  const [actual, setActual] = useState(activity.actualDate ?? '');
  const done = ['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(activity.state);
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, string | null> = {};
      if (planned !== (activity.plannedDate ?? '')) body.plannedDate = planned || null;
      if (replanned !== (activity.replannedDate ?? '')) body.replannedDate = replanned || null;
      if (actual !== (activity.actualDate ?? '')) body.actualDate = actual || null;
      return api.patch<ActivityDetail>(`/activities/${activity.id}`, body);
    },
    onSuccess: async (res) => {
      qc.setQueryData(activityKeys.detail(activity.id), res);
      await Promise.all([qc.invalidateQueries({ queryKey: activityKeys.all }), qc.invalidateQueries({ queryKey: ['sites'] })]);
      toast('Planejamento atualizado.');
      onClose();
    },
  });
  return (
    <FormDialog
      title="Planejamento"
      subtitle={`Prazo de SLA: ${formatDay(activity.slaDueDate)}`}
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.error}
      submitLabel="Salvar"
      maxWidth={520}
    >
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
        <TextInput label="Data planejada" type="date" value={planned} onValueChange={setPlanned} />
        <TextInput label="Data replanejada" type="date" value={replanned} onValueChange={setReplanned} />
      </Box>
      <TextInput
        label="Data real"
        type="date"
        value={actual}
        onValueChange={setActual}
        disabled={!done}
        help={done ? 'Preenchida na aprovação interna; ajuste se precisar.' : 'Preenchida automaticamente na aprovação interna.'}
      />
    </FormDialog>
  );
}

/** Admin: who executes this task. Tasks are created without one and assigned later (like an issue's assignee). */
function ExecutorPanel({ activity }: { activity: ActivityDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const lookups = useLookups();
  const current = activity.partner?.id ?? '';
  const [partnerId, setPartnerId] = useState(current);
  const editable = OPEN_STATES.includes(activity.state);
  const assign = useMutation({
    mutationFn: (id: string | null) => api.patch<ActivityDetail>(`/activities/${activity.id}`, { partnerId: id }),
    onSuccess: (res, id) => {
      qc.setQueryData(activityKeys.detail(activity.id), res);
      void qc.invalidateQueries({ queryKey: activityKeys.all });
      void qc.invalidateQueries({ queryKey: ['sites'] });
      setPartnerId(res.partner?.id ?? '');
      toast(id ? `Tarefa atribuída a ${res.partner?.name ?? 'executor'}. Ele foi avisado.` : 'Executor removido da tarefa.');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const partners = (lookups.data?.partners ?? []).filter((p) => p.active);
  return (
    <Panel>
      <PanelHead title="Executor" />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Box sx={{ fontSize: 14, fontWeight: activity.partner ? 700 : 400, color: activity.partner ? tokens.ink : tokens.muted }}>
          {activity.partner?.name ?? 'Ninguém atribuído ainda'}
        </Box>
        {activity.partner && (
          <Box>
            <EmailSignalButton size="small" target={{ partnerId: activity.partner.id, activityIds: [activity.id] }} />
          </Box>
        )}
        {editable ? (
          <>
            <SelectInput
              label={activity.partner ? 'Trocar por' : 'Atribuir a'}
              value={partnerId}
              onValueChange={setPartnerId}
              placeholder="Escolha o executor"
              options={partners.map((p) => ({ value: p.id, label: p.name }))}
            />
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Button size="small" variant="cta" disabled={!partnerId || partnerId === current || assign.isPending} onClick={() => assign.mutate(partnerId)}>
                {activity.partner ? 'Trocar executor' : 'Atribuir'}
              </Button>
              {activity.partner && (
                <Button size="small" variant="link" disabled={assign.isPending} onClick={() => assign.mutate(null)} sx={{ color: tokens.danger }}>
                  Remover executor
                </Button>
              )}
            </Box>
          </>
        ) : (
          <Box sx={{ fontSize: 12.5, color: tokens.muted }}>Depois da entrega o executor não muda.</Box>
        )}
      </PanelBody>
    </Panel>
  );
}

/** Admin: release the delivery early and set the step's situation in the site's flow. */
function FlowPanel({ activity }: { activity: ActivityDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const done = (res: ActivityDetail, message: string) => {
    qc.setQueryData(activityKeys.detail(activity.id), res);
    void qc.invalidateQueries({ queryKey: activityKeys.all });
    void qc.invalidateQueries({ queryKey: ['sites'] });
    toast(message);
  };
  const release = useMutation({
    mutationFn: () => api.post<ActivityDetail>(`/activities/${activity.id}/release`),
    onSuccess: (res) => done(res, 'Entrega liberada. O executor foi avisado.'),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const flow = useMutation({
    mutationFn: (status: FlowStatus) => api.put<ActivityDetail>(`/activities/${activity.id}/flow`, { status }),
    onSuccess: (res) => done(res, 'Fluxo do site atualizado.'),
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const pending = activity.state === 'PENDING';
  const editable = !pending && !activity.lastDeliveredAt && [...OPEN_STATES, 'PRE_COMPLETED', 'NOT_APPLICABLE'].includes(activity.state);
  const releasable = !activity.deliveryReleased && !activity.awaitsClient && OPEN_STATES.includes(activity.state);
  return (
    <Panel>
      <PanelHead title="Fluxo" subtitle="Liberação da entrega e situação desta etapa no site." />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {OPEN_STATES.includes(activity.state) && (
          <Between
            label="Entrega"
            value={
              activity.deliveryReleased
                ? activity.deliveryReleaseSource === 'MANUAL'
                  ? 'Liberada à mão'
                  : 'Liberada'
                : activity.awaitsClient
                  ? 'Aguardando o cliente'
                  : 'Aguardando liberação'
            }
            strong={false}
          />
        )}
        {releasable && (
          <Button variant="outline" startIcon={<Unlock size={15} />} disabled={release.isPending} onClick={() => release.mutate()}>
            Liberar entrega agora
          </Button>
        )}
        <SelectInput
          label="Situação no fluxo"
          value={flowStatusOf(activity.state)}
          onValueChange={(v) => flow.mutate(v as FlowStatus)}
          disabled={!editable || flow.isPending}
          help={editable ? undefined : pending ? 'Resolva a pendência antes de mudar o fluxo.' : 'Depois de uma entrega a etapa não sai mais do fluxo.'}
          options={(Object.keys(FLOW_LABEL) as FlowStatus[]).map((k) => ({ value: k, label: FLOW_LABEL[k] }))}
        />
      </PanelBody>
    </Panel>
  );
}

/** Where the task is shown on the board, for whoever may put it in (or take it out of) a created column. */
function ColumnPanel({ activity }: { activity: ActivityDetail }) {
  const toast = useToast();
  const setColumn = useSetColumn();
  const [key, setKey] = useState('');
  const [asking, setAsking] = useState(false);
  const option = activity.columnOptions.find((o) => o.key === key);
  const submit = () => {
    if (!option) return;
    if (option.fields.length || option.missing) {
      setAsking(true);
      return;
    }
    setColumn.mutate(
      { id: activity.id, columnId: option.key === activity.state ? null : option.key, expectedState: activity.state },
      { onSuccess: () => toast(`Movida para "${option.title}".`), onError: (e) => toast(errorMessage(e), 'error') },
    );
  };
  return (
    <Panel>
      <PanelHead title="Coluna no quadro" />
      <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Box sx={{ fontSize: 14, fontWeight: 700, color: tokens.ink }}>{activity.column?.title ?? STATE_LABEL[activity.state]}</Box>
        <SelectInput
          label="Mover para"
          value={option ? key : ''}
          onValueChange={setKey}
          placeholder="Escolha a coluna"
          options={activity.columnOptions.map((o) => ({ value: o.key, label: o.title }))}
        />
        <Box>
          <Button size="small" variant="cta" disabled={!option || setColumn.isPending} onClick={submit}>
            Mover
          </Button>
        </Box>
      </PanelBody>
      {asking && option && (
        <ColumnEntryDialog card={activity} column={{ id: option.key, title: option.title, fields: option.fields }} missing={option.missing} onClose={() => setAsking(false)} />
      )}
    </Panel>
  );
}

function groupByRevision(files: FileItem[]) {
  const map = new Map<number, FileItem[]>();
  for (const f of files) map.set(f.revision ?? 0, [...(map.get(f.revision ?? 0) ?? []), f]);
  return [...map.entries()].sort((a, b) => b[0] - a[0]);
}

export default function ActivityPage() {
  const { activityId = '' } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  // Admin and PMO see the whole task; only the admin changes it (the PMO reads, server-enforced).
  const { base, seesAll, canEdit } = useArea();
  const ownPartner = user?.partner?.id;
  const query = useActivity(activityId);
  const [action, setAction] = useState<TransitionAction | null>(null);
  const [editing, setEditing] = useState<'forecast' | 'planning' | 'openPendency' | 'resolvePendency' | null>(null);

  if (query.isPending) return <LoadingBlock />;
  if (query.isError) return <ErrorBlock error={query.error} onRetry={() => query.refetch()} />;
  const a = query.data;
  const refresh = () => qc.invalidateQueries({ queryKey: activityKeys.detail(a.id) });
  const removeFile = async (f: FileItem) => {
    await api.delete(`/files/${f.id}`);
    await refresh();
  };
  const current = a.submissions.filter((f) => f.revision === a.revision);
  const previous = groupByRevision(a.submissions.filter((f) => f.revision !== a.revision));
  // An executor only on its own task (a task with no executor matches nobody).
  const isOwnTask = !!ownPartner && a.partner?.id === ownPartner;
  const canUpload = a.state === 'IN_PROGRESS' && (canEdit || isOwnTask);
  // The executor may remove its own files of the revision being worked on (server-enforced).
  const canRemoveCurrent = canEdit || (isOwnTask && a.state === 'IN_PROGRESS');
  const backTo = seesAll ? `${base}/quadro?projectId=${a.project.id}` : '/parceiro';

  return (
    <>
      <Box
        component={RouterLink}
        to={backTo}
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 13, color: tokens.muted, textDecoration: 'none', mb: 1.5, '&:hover': { color: tokens.primary } }}
      >
        <ArrowLeft size={15} /> {seesAll ? 'Quadro' : 'Minhas atividades'}
      </Box>
      <PageHeading
        eyebrow={`${a.project.name} · Código do cliente ${a.site.clientCode}`}
        title={
          <Box component="span" sx={{ display: 'inline-flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
            {a.site.siteCode} · {a.deliverable.name}
            <StatusChip label={STATE_LABEL[a.state]} tone={STATE_TONE[a.state]} />
            {a.column && <StatusChip label={a.column.title} tone="lime" />}
            <StatusChip label={revisionLabel(a.revision)} tone="neutral" />
            {a.reworkSource && a.state !== 'APPROVED' && <StatusChip label={a.reworkSource === 'CLIENT' ? 'Devolvido pelo cliente' : 'Reprovado'} tone="red" />}
            {a.overdue && <StatusChip label="Atrasado" tone="red" />}
          </Box>
        }
        subtitle={[a.site.name, a.site.city ? `${a.site.city}/${a.site.uf}` : a.site.uf, seesAll ? (a.partner?.name ?? 'Sem executor') : null].filter(Boolean).join(' — ')}
        actions={[
          ...a.actions.map((act) => {
            const needsFile = act === 'DELIVER' && !a.hasSubmission;
            const needsReview = act === 'DELIVER' && aiReviewBlocksDelivery(a.aiReview);
            const button = (
              <Button
                key={act}
                variant={act === 'REJECT' || act === 'CLIENT_RETURN' || act === 'RECALL' ? 'outline' : 'cta'}
                disabled={needsFile || needsReview}
                onClick={() => setAction(act)}
                sx={act === 'REJECT' || act === 'CLIENT_RETURN' ? { color: tokens.danger } : undefined}
              >
                {ACTION_LABEL[act]}
              </Button>
            );
            const blocked = needsReview
              ? aiReviewBlockMessage(a.aiReview.status, a.aiReview.errorCode, a.aiReview.stale)
              : needsFile
                ? `Envie o arquivo da ${revisionLabel(a.revision)} para entregar.`
                : null;
            return blocked ? (
              <Tooltip key={act} title={blocked}>
                <span>{button}</span>
              </Tooltip>
            ) : (
              button
            );
          }),
          a.canOpenPendency && (
            <Button key="open-pendency" variant="outline" startIcon={<OctagonPause size={15} />} onClick={() => setEditing('openPendency')}>
              Levantar pendência
            </Button>
          ),
          a.canResolvePendency && (
            <Button key="resolve-pendency" variant="cta" onClick={() => setEditing('resolvePendency')}>
              Resolver pendência
            </Button>
          ),
        ]}
      />

      <Panel sx={{ mb: 2.5 }}>
        <PanelHead
          title="Linha do tempo do site"
          subtitle="Cada etapa deste site, quem faz e quando andou."
          actions={
            seesAll ? (
              <Button size="small" variant="outline" component={RouterLink} to={`${base}/sites/${a.site.id}`}>
                Abrir o site
              </Button>
            ) : undefined
          }
        />
        <PanelBody>
          <SiteTimeline steps={a.pipeline} currentId={a.id} />
        </PanelBody>
      </Panel>

      <TwoCol ratio="1.5fr .8fr">
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
          {a.pendency && (
            <Note tone="red">
              Tarefa parada por uma pendência: <strong>{a.pendency.title}</strong>. O prazo está pausado
              {a.pendency.dueDateIfSolvedToday && ` (se for resolvida hoje, fica em ${formatDay(a.pendency.dueDateIfSolvedToday)})`}.
              {!a.canResolvePendency && ' A equipe Rollup avisa quando ela puder continuar.'}
            </Note>
          )}
          {a.columnLocked && (
            <Note tone="yellow">
              {a.column ? `A tarefa está na coluna "${a.column.title}" do quadro` : 'A equipe Rollup separou esta tarefa no quadro'}: só quem foi autorizado pode movê-la agora.
            </Note>
          )}
          {a.awaitsClient && OPEN_STATES.includes(a.state) && (
            <Note tone="yellow">
              Esta etapa aguarda a aprovação do cliente em {a.blockedBy ?? 'a etapa anterior'} deste site.{' '}
              {a.state === 'IN_PROGRESS' ? 'O trabalho já iniciado pode continuar, mas a entrega só é liberada depois disso.' : 'Ela só pode ser iniciada depois disso.'} O prazo só
              começa a contar na liberação.
            </Note>
          )}
          {a.state === 'ON_HOLD' && (
            <Note tone="yellow">
              Tarefa em On hold: está liberada, mas não é para fazer agora. O prazo automático não conta enquanto ela estiver aqui.{' '}
              {canEdit ? 'Para liberar o início, arraste para A fazer no Quadro.' : 'A equipe Rollup avisa quando ela entrar em A fazer.'}
            </Note>
          )}
          {!a.deliveryReleased && !a.awaitsClient && OPEN_STATES.includes(a.state) && (
            <Note tone="yellow">
              Entrega ainda não liberada: aguarda {a.blockedBy ?? 'a etapa anterior'} deste site ser aprovado(a) ou a liberação pela equipe Rollup.{' '}
              {a.state === 'IN_PROGRESS' ? 'Você pode continuar trabalhando e enviando arquivos.' : 'Você já pode iniciar e trabalhar em paralelo.'} O prazo só começa a contar na
              liberação.
            </Note>
          )}
          {(a.state === 'PRE_COMPLETED' || a.state === 'NOT_APPLICABLE') && (
            <Note>{a.state === 'PRE_COMPLETED' ? 'Esta etapa foi concluída antes do Rollup.' : 'Esta etapa não faz parte do fluxo deste site.'}</Note>
          )}
          {a.state === 'TODO' && !a.packageReady && (
            <Note tone="yellow">
              {canEdit
                ? 'O pacote de entrada deste site ainda não está pronto. Anexe um arquivo em "Anexos da tarefa" e ele fica pronto sozinho. O prazo começa a contar a partir daí.'
                : 'O pacote de entrada deste site ainda não foi liberado. O prazo começa a contar quando ele ficar pronto.'}
            </Note>
          )}
          {a.reworkSource && a.state === 'IN_PROGRESS' && (
            <Note tone="red">
              {a.reworkSource === 'CLIENT' ? 'O cliente devolveu este documento.' : 'A revisão interna reprovou este documento.'} Veja o motivo no histórico e envie a{' '}
              {revisionLabel(a.revision)}.
            </Note>
          )}
          <Panel>
            <PanelHead
              title={`Entrega — ${revisionLabel(a.revision)}`}
              subtitle="O sistema renomeia os arquivos no padrão SITE_DOCUMENTO_REVnn; o nome original fica registrado."
            />
            <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              {canUpload && <UploadBox target={{ purpose: 'SUBMISSION', activityId: a.id }} allowed={a.allowedExtensions} onUploaded={() => void refresh()} />}
              {isOwnTask && a.actions.includes('START') && <Box sx={{ fontSize: 13, color: tokens.muted }}>Inicie a atividade para enviar arquivos.</Box>}
              <FileList
                files={current}
                zipName={`${a.site.siteCode}_${a.deliverable.code}_${revisionLabel(a.revision)}.zip`}
                onDelete={canRemoveCurrent ? removeFile : undefined}
                empty="Nenhum arquivo nesta revisão."
              />
              {previous.map(([rev, files]) => (
                <Box key={rev} sx={{ borderTop: `1px solid ${tokens.line}`, pt: 1.5 }}>
                  <Box sx={{ fontSize: 12, fontWeight: 700, color: tokens.muted, letterSpacing: '0.06em', textTransform: 'uppercase', mb: 0.5 }}>{revisionLabel(rev)}</Box>
                  <FileList files={files} zipName={`${a.site.siteCode}_${a.deliverable.code}_${revisionLabel(rev)}.zip`} onDelete={canEdit ? removeFile : undefined} />
                </Box>
              ))}
            </PanelBody>
          </Panel>
          <CommentsPanel key={`comments:${a.id}`} activityId={a.id} canComment={canEdit || isOwnTask} />
          {a.pendencies.length > 0 && (
            <Panel>
              <PanelHead title="Pendências" subtitle="O que parou esta tarefa, e como foi resolvido." />
              <PanelBody>
                <PendencyList items={a.pendencies} />
              </PanelBody>
            </Panel>
          )}
          <AiReviewPanel activity={a} isOwnTask={isOwnTask} canEdit={canEdit} />
          {(a.site.scope || a.site.scopeDetail) && (
            <Panel>
              <PanelHead
                title="O que será feito no site"
                subtitle={[a.site.scope && `Escopo ${a.site.scope}`, a.site.towerOwner && `Detentora ${a.site.towerOwner}`].filter(Boolean).join(' · ') || undefined}
              />
              <PanelBody>
                {a.site.scopeDetail ? <ScopeDetail text={a.site.scopeDetail} /> : <Box sx={{ fontSize: 13.5, color: tokens.muted }}>Sem detalhe do escopo.</Box>}
              </PanelBody>
            </Panel>
          )}
          <Panel>
            <PanelHead title="Anexos da tarefa" subtitle="Material de referência enviado pela equipe Rollup, por campo." />
            <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              {canEdit && (
                // The first attachment marks the site package as ready: board cards change too.
                <PackageUploader
                  siteId={a.site.id}
                  fixedActivityId={a.id}
                  fields={a.attachmentFields}
                  allowed={a.allowedExtensions}
                  onUploaded={() => void qc.invalidateQueries({ queryKey: activityKeys.all })}
                />
              )}
              <PackageView
                files={a.inputPackage}
                fields={a.attachmentFields}
                zipName={`${a.site.siteCode}_${a.deliverable.code}_anexos.zip`}
                onDelete={canEdit ? removeFile : undefined}
                empty="Nenhum anexo para esta tarefa ainda."
              />
            </PanelBody>
          </Panel>
          {a.previousFiles.length > 0 && (
            <Panel>
              <PanelHead title="Anexos das etapas anteriores" subtitle="O que foi entregue e anexado em cada etapa deste site antes desta." />
              <PanelBody>
                <PreviousFiles files={a.previousFiles} steps={a.pipeline} siteCode={a.site.siteCode} taskPath={seesAll ? `${base}/atividades` : undefined} />
              </PanelBody>
            </Panel>
          )}
          <Panel>
            <PanelHead title="Histórico" />
            <PanelBody>
              <History items={a.history} />
            </PanelBody>
          </Panel>
        </Box>

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
          {canEdit && <ExecutorPanel key={`${a.id}:${a.partner?.id ?? '-'}`} activity={a} />}
          <Panel>
            <PanelHead
              title="Prazos"
              actions={
                canEdit ? (
                  <Button size="small" variant="outline" startIcon={<Pencil size={15} />} onClick={() => setEditing('planning')}>
                    Editar
                  </Button>
                ) : isOwnTask && OPEN_STATES.includes(a.state) ? (
                  <Button size="small" variant="outline" startIcon={<CalendarClock size={15} />} onClick={() => setEditing('forecast')}>
                    Informar previsão
                  </Button>
                ) : undefined
              }
            />
            <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              <Between
                label="Prazo"
                value={
                  <Box component="span" sx={{ color: a.overdue ? tokens.danger : undefined }}>
                    {formatDay(a.dueDate)}
                  </Box>
                }
              />
              <Between label="SLA" value={formatDay(a.slaDueDate)} strong={false} />
              <Between label="Planejado" value={formatDay(a.plannedDate)} strong={false} />
              {a.replannedDate && <Between label="Replanejado" value={formatDay(a.replannedDate)} strong={false} />}
              <Between label="Previsão do executor" value={formatDay(a.forecastDate)} strong={false} />
              {a.actualDate && <Between label="Concluído (data real)" value={formatDay(a.actualDate)} />}
              <Between label="Prazo contando desde" value={a.availableAt ? formatDateTime(a.availableAt) : '—'} strong={false} />
              {a.startedAt && <Between label="Iniciado em" value={formatDateTime(a.startedAt)} strong={false} />}
              {a.lastDeliveredAt && <Between label="Última entrega" value={formatDateTime(a.lastDeliveredAt)} strong={false} />}
            </PanelBody>
          </Panel>
          {a.columnOptions.length > 0 && <ColumnPanel activity={a} />}
          {canEdit && <FlowPanel activity={a} />}
        </Box>
      </TwoCol>

      {action && (
        <TransitionDialog
          activity={a}
          action={action}
          categories={a.rejectionCategories}
          checklist={a.checklist}
          initialNote={a.aiReview.deliveryNote}
          onClose={() => setAction(null)}
        />
      )}
      {editing === 'forecast' && <ForecastDialog activity={a} onClose={() => setEditing(null)} />}
      {editing === 'openPendency' && <OpenPendencyDialog card={a} onClose={() => setEditing(null)} />}
      {editing === 'resolvePendency' && <ResolvePendencyDialog card={a} onClose={() => setEditing(null)} />}
      {editing === 'planning' && <PlanningDialog activity={a} onClose={() => setEditing(null)} />}
    </>
  );
}
