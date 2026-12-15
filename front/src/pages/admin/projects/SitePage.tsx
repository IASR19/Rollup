import { Box, Button } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, PackageCheck, PackageX, Pencil, Trash2, Unlock } from 'lucide-react';
import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';

import { useArea } from '@/context/area';
import { PackageUploader, PackageView } from '@/features/activities/InputPackage';
import { activityKeys } from '@/features/activities/queries';
import { EmailSignalButton } from '@/features/email-signal/EmailSignalDialog';
import { PmoSitePanel } from '@/features/pmo/PmoSitePanel';
import { ScopeDetail } from '@/features/projects/ScopeDetail';
import { useLookups } from '@/features/projects/queries';
import {
  type ActivityState,
  FLOW_LABEL,
  type FlowStatus,
  flowStatusOf,
  revisionLabel,
  OPEN_STATES,
  type SiteActivity,
  type SiteDetail,
  type SiteHistoryItem,
  STATE_LABEL,
  STATE_TONE,
  STRUCTURE_LABEL,
} from '@/features/projects/types';
import { formatDateTime, formatDay, formatMonth } from '@/lib/format';
import { api, errorMessage } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { StatusChip } from '@/shared/ui/Feedback';
import { SelectInput } from '@/shared/ui/Fields';
import { Between, PageHeading, Panel, PanelBody, PanelHead, TwoCol } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { SiteFormDialog } from './SiteFormDialog';

function describeEvent(e: SiteHistoryItem, deliverable: string | undefined): string {
  const doc = deliverable ? `${deliverable}: ` : '';
  switch (e.kind) {
    case 'STATE':
      if (e.action === 'AUTO') return `${doc}${e.toState === 'TODO' ? 'pronto para entrega' : 'voltou a aguardar a etapa anterior'}`;
      return `${doc}${e.fromState ? STATE_LABEL[e.fromState] : '—'} → ${e.toState ? STATE_LABEL[e.toState] : '—'}`;
    case 'ASSIGN':
      return `${doc}${e.data?.to ? 'executor atribuído' : 'executor removido'}`;
    case 'DATES': {
      const planned = (e.data?.planned as (string | null)[] | undefined) ?? [];
      const replanned = (e.data?.replanned as (string | null)[] | undefined) ?? [];
      const parts: string[] = [];
      if (planned[0] !== planned[1]) parts.push(`planejado ${formatDay(planned[1])}`);
      if (replanned[0] !== replanned[1]) parts.push(`replanejado ${formatDay(replanned[1])}`);
      return `${doc}${parts.join(' · ') || 'datas alteradas'}`;
    }
    case 'RELEASE':
      return `${doc}${e.action === 'MANUAL' ? 'entrega liberada pela equipe Rollup' : 'entrega liberada (etapa anterior concluída)'}`;
    case 'FLOW':
      return `${doc}${e.action === 'ACTIVE' ? 'voltou para o fluxo do site' : e.action === 'PRE_COMPLETED' ? 'marcado como já concluído' : 'marcado como não se aplica'}`;
    case 'FORECAST':
      return `${doc}${e.data?.to ? `previsão do executor ${formatDay(e.data.to as string)}` : 'previsão do executor removida'}`;
    default:
      return doc;
  }
}

/**
 * Admin controls of one step: executor, situation in the site's flow and early delivery release
 * (`canRelease`: not in a project that waits for the client's approval).
 */
function StepFlow({ siteId, a, partners, canRelease }: { siteId: string; a: SiteActivity; partners: { id: string; name: string; active: boolean }[]; canRelease: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = () => qc.invalidateQueries({ queryKey: ['site', siteId] });
  const canReassign = OPEN_STATES.includes(a.state);
  const assign = useMutation({
    mutationFn: (partnerId: string) => api.patch(`/activities/${a.id}`, { partnerId: partnerId || null }),
    onSuccess: async (_res, partnerId) => {
      await refresh();
      void qc.invalidateQueries({ queryKey: ['sites'] });
      toast(partnerId ? `${a.deliverableName} atribuído a ${partners.find((p) => p.id === partnerId)?.name ?? 'executor'}.` : `${a.deliverableName} ficou sem executor.`);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const options = partners.filter((p) => p.active || p.id === a.partner?.id);
  const flow = useMutation({
    mutationFn: (status: FlowStatus) => api.put(`/activities/${a.id}/flow`, { status }),
    onSuccess: refresh,
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const release = useMutation({
    mutationFn: () => api.post(`/activities/${a.id}/release`),
    onSuccess: async () => {
      await refresh();
      toast(`Entrega de ${a.deliverableName} liberada.`);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-end', flexWrap: 'wrap', gridColumn: { sm: '2 / -1' } }}>
      <Box sx={{ minWidth: 200, flex: '0 1 240px' }}>
        <SelectInput
          label="Executor"
          value={a.partner?.id ?? ''}
          disabled={!canReassign || assign.isPending}
          help={canReassign ? undefined : 'Depois da entrega o executor não muda.'}
          onValueChange={(v) => assign.mutate(v)}
          options={[{ value: '', label: 'Sem executor' }, ...options.map((p) => ({ value: p.id, label: p.name }))]}
        />
      </Box>
      <Box sx={{ minWidth: 200, flex: '0 1 240px' }}>
        <SelectInput
          label="Situação no fluxo"
          value={flowStatusOf(a.state)}
          disabled={!a.flowEditable || flow.isPending}
          onValueChange={(v) => flow.mutate(v as FlowStatus)}
          options={(Object.keys(FLOW_LABEL) as FlowStatus[]).map((k) => ({ value: k, label: FLOW_LABEL[k] }))}
        />
      </Box>
      {canRelease && !a.deliveryReleased && OPEN_STATES.includes(a.state) && (
        <Button size="small" variant="outline" startIcon={<Unlock size={14} />} disabled={release.isPending} onClick={() => release.mutate()} sx={{ mb: 0.25 }}>
          Liberar entrega
        </Button>
      )}
      {a.partner && (
        <Box sx={{ mb: 0.25 }}>
          <EmailSignalButton size="small" target={{ partnerId: a.partner.id, activityIds: [a.id] }} />
        </Box>
      )}
    </Box>
  );
}

export function HistoryList({ items, names }: { items: SiteHistoryItem[]; names: Map<string, string> }) {
  if (!items.length) return <EmptyState title="Sem movimentações ainda" />;
  return (
    <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {items.map((e) => (
        <Box
          component="li"
          key={e.id}
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: '150px 1fr' },
            gap: { xs: 0.25, sm: 2 },
            py: 1.25,
            borderBottom: `1px solid ${tokens.lineSoft}`,
            '&:last-of-type': { borderBottom: 0 },
          }}
        >
          <Box
            sx={{
              fontSize: 12,
              color: tokens.muted,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {formatDateTime(e.createdAt)}
          </Box>
          <Box sx={{ fontSize: 13.5, color: tokens.ink }}>
            {describeEvent(e, names.get(e.activityId))}
            {e.revision > 0 && (
              <Box component="span" sx={{ color: tokens.muted }}>
                {' '}
                · {revisionLabel(e.revision)}
              </Box>
            )}
            {(e.category || e.reason) && (
              <Box sx={{ fontSize: 13, color: tokens.label, mt: 0.25 }}>
                {e.category && <strong>{e.category}: </strong>}
                {e.reason}
              </Box>
            )}
            <Box sx={{ fontSize: 12, color: tokens.subtle }}>{e.userName ?? 'Automático'}</Box>
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export default function SitePage() {
  const { siteId = '' } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const { base, canEdit } = useArea();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'DELETE' | 'PACKAGE_READY' | 'PACKAGE_NOT_READY' | null>(null);
  const lookups = useLookups();
  const site = useQuery({
    queryKey: ['site', siteId],
    queryFn: () => api.get<SiteDetail>(`/sites/${siteId}`),
  });
  const settings = useQuery({
    queryKey: ['catalog', 'settings'],
    queryFn: () => api.get<{ allowedExtensions: string[] }>('/catalog/settings'),
    staleTime: 60_000,
  });

  const act = useMutation({
    mutationFn: async (action: 'DELETE' | 'PACKAGE_READY' | 'PACKAGE_NOT_READY') => {
      const s = site.data!;
      if (action === 'DELETE') return api.delete(`/sites/${s.id}`);
      return api.post('/sites/bulk', {
        projectId: s.project.id,
        siteIds: [s.id],
        action,
      });
    },
    onSuccess: async (_, action) => {
      const s = site.data!;
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['sites', s.project.id] });
      if (action === 'DELETE') {
        toast('Site excluído.');
        navigate(`${base}/projetos/${s.project.id}`);
        return;
      }
      await qc.invalidateQueries({ queryKey: ['site', s.id] });
      toast(action === 'PACKAGE_READY' ? 'Pacote de entrada marcado como pronto.' : 'Pacote de entrada voltou para pendente.');
    },
  });

  if (site.isPending) return <LoadingBlock />;
  if (site.isError) return <ErrorBlock error={site.error} onRetry={() => site.refetch()} />;
  const s = site.data;
  const names = new Map(s.activities.map((a) => [a.id, a.deliverableName]));

  return (
    <>
      <Box
        component={RouterLink}
        to={`${base}/projetos/${s.project.id}`}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          fontSize: 13,
          color: tokens.muted,
          textDecoration: 'none',
          mb: 1.5,
          '&:hover': { color: tokens.primary },
        }}
      >
        <ArrowLeft size={15} /> {s.project.name}
      </Box>
      <PageHeading
        eyebrow={`Código do cliente ${s.clientCode}`}
        title={
          <Box
            component="span"
            sx={{
              display: 'inline-flex',
              gap: 1.25,
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            {s.siteCode}
            <StatusChip label={s.stageLabel} tone={s.stage === 'CLIENT_APPROVED' ? 'green' : s.stage === 'DEMAND' ? 'neutral' : 'blue'} />
          </Box>
        }
        subtitle={[s.name, s.city ? `${s.city}/${s.uf}` : s.uf].filter(Boolean).join(' — ')}
        actions={
          canEdit && (
            <>
              <Button variant="outline" startIcon={<Pencil />} onClick={() => setEditing(true)}>
                Editar
              </Button>
              <Button variant="outline" startIcon={<Trash2 />} onClick={() => setConfirm('DELETE')} sx={{ color: tokens.danger }}>
                Excluir
              </Button>
            </>
          )
        }
      />
      <TwoCol ratio="1.5fr .8fr">
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2.5,
            minWidth: 0,
          }}
        >
          <Panel>
            <PanelHead title="Documentos do site" subtitle="Um por etapa do pipeline do projeto, na ordem de produção." />
            <PanelBody flush>
              {s.activities.map((a, i) => {
                const due = a.dueDate;
                return (
                  <Box
                    key={a.id}
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: {
                        xs: '1fr',
                        sm: '36px 1.2fr 1fr 1fr',
                      },
                      gap: { xs: 1, sm: 2 },
                      alignItems: 'center',
                      px: 2.5,
                      py: 2,
                      borderBottom: `1px solid ${tokens.lineSoft}`,
                      '&:last-of-type': { borderBottom: 0 },
                    }}
                  >
                    <Box
                      sx={{
                        fontFamily: tokens.fontDisplay,
                        fontWeight: 800,
                        color: tokens.subtle,
                        fontSize: 13,
                      }}
                    >
                      {String(i + 1).padStart(2, '0')}
                    </Box>
                    <Box>
                      <Box
                        component={RouterLink}
                        to={`${base}/atividades/${a.id}`}
                        sx={{ fontWeight: 700, color: tokens.ink, textDecoration: 'none', '&:hover': { color: tokens.primary, textDecoration: 'underline' } }}
                      >
                        {a.deliverableName}
                      </Box>
                      <Box sx={{ fontSize: 12, color: tokens.muted }}>
                        {revisionLabel(a.revision)} · {a.partner?.name ?? 'sem executor'}
                      </Box>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                      <StatusChip label={STATE_LABEL[a.state as ActivityState]} tone={STATE_TONE[a.state as ActivityState]} />
                      {a.reworkSource && <StatusChip label={a.reworkSource === 'CLIENT' ? 'Devolvido pelo cliente' : 'Reprovado'} tone="red" />}
                      {a.state === 'IN_PROGRESS' && !a.deliveryReleased && <StatusChip label="Em paralelo · entrega não liberada" tone="neutral" />}
                    </Box>
                    <Box
                      sx={{
                        fontSize: 12.5,
                        color: tokens.label,
                        lineHeight: 1.5,
                      }}
                    >
                      <div>Prazo: {formatDay(due)}</div>
                      {a.forecastDate && <div>Previsão do executor: {formatDay(a.forecastDate)}</div>}
                      {a.actualDate && <div>Concluído: {formatDay(a.actualDate)}</div>}
                    </Box>
                    {canEdit && <StepFlow siteId={s.id} a={a} partners={lookups.data?.partners ?? []} canRelease={s.project.dependencyTrigger !== 'CLIENT_APPROVAL'} />}
                  </Box>
                );
              })}
            </PanelBody>
          </Panel>
          <Panel>
            <PanelHead title="Histórico" subtitle="Quem fez o quê e quando, em todos os documentos do site." />
            <PanelBody>
              <HistoryList items={s.history} names={names} />
            </PanelBody>
          </Panel>
        </Box>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2.5,
            minWidth: 0,
          }}
        >
          <Panel>
            <PanelHead title="Pacote de entrada" subtitle="Anexos que o executor baixa para produzir, por campo. Podem valer para o site inteiro ou a partir de uma etapa." />
            <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              {canEdit && (
                <PackageUploader
                  siteId={s.id}
                  fields={s.attachmentFields}
                  tasks={s.activities.filter((a) => a.state !== 'NOT_APPLICABLE').map((a) => ({ id: a.id, name: a.deliverableName }))}
                  allowed={settings.data?.allowedExtensions}
                  onUploaded={() => void Promise.all([qc.invalidateQueries({ queryKey: ['site', s.id] }), qc.invalidateQueries({ queryKey: activityKeys.all })])}
                />
              )}
              <PackageView
                showTask
                fields={s.attachmentFields}
                files={s.inputPackage}
                zipName={`${s.siteCode}_pacote-de-entrada.zip`}
                empty="Nenhum arquivo no pacote ainda."
                onDelete={
                  canEdit
                    ? async (f) => {
                        await api.delete(`/files/${f.id}`);
                        await qc.invalidateQueries({ queryKey: ['site', s.id] });
                      }
                    : undefined
                }
              />
              {s.inputPackageReadyAt ? (
                <>
                  <StatusChip label={`Pronto desde ${formatDateTime(s.inputPackageReadyAt)}`} tone="green" />
                  {canEdit && (
                    <Button variant="outline" startIcon={<PackageX />} onClick={() => setConfirm('PACKAGE_NOT_READY')}>
                      Voltar para pendente
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <StatusChip label="Pendente" tone="yellow" />
                  {canEdit && (
                    <Button variant="cta" startIcon={<PackageCheck />} onClick={() => setConfirm('PACKAGE_READY')}>
                      Marcar como pronto
                    </Button>
                  )}
                </>
              )}
            </PanelBody>
          </Panel>
          <Panel>
            <PanelHead title="Dados do site" />
            <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              <Between label="Escopo" value={s.scope?.name ?? '—'} />
              <Between label="Meta" value={s.target ? formatMonth(s.target.month, true) : '—'} />
              <Between label="Demanda recebida" value={formatDay(s.demandReceivedAt)} />
              <Between label="Região" value={s.region ?? '—'} />
              <Between label="Estrutura" value={s.structureType ? STRUCTURE_LABEL[s.structureType] : '—'} />
              <Between label="Detentora" value={s.towerOwner ?? '—'} />
              <Between
                label="Coordenadas"
                value={s.latitude !== null && s.longitude !== null ? `${String(s.latitude).replace('.', ',')}; ${String(s.longitude).replace('.', ',')}` : '—'}
              />
              {s.notes && (
                <Box
                  sx={{
                    fontSize: 13,
                    color: tokens.label,
                    borderTop: `1px solid ${tokens.lineSoft}`,
                    pt: 1.25,
                  }}
                >
                  {s.notes}
                </Box>
              )}
            </PanelBody>
          </Panel>
          {s.scopeDetail && (
            <Panel>
              <PanelHead title="Detalhe do escopo" subtitle="É o que o executor vê na tarefa." />
              <PanelBody>
                <ScopeDetail text={s.scopeDetail} />
              </PanelBody>
            </Panel>
          )}
          <PmoSitePanel siteId={s.id} />
        </Box>
      </TwoCol>

      {editing && <SiteFormDialog project={{ id: s.project.id, targets: [] }} site={s} onClose={() => setEditing(false)} />}
      {confirm && (
        <ConfirmDialog
          open
          title={
            {
              DELETE: 'Excluir este site?',
              PACKAGE_READY: 'Marcar pacote como pronto?',
              PACKAGE_NOT_READY: 'Voltar pacote para pendente?',
            }[confirm]
          }
          confirmLabel={
            {
              DELETE: 'Excluir site',
              PACKAGE_READY: 'Marcar como pronto',
              PACKAGE_NOT_READY: 'Voltar para pendente',
            }[confirm]
          }
          danger={confirm === 'DELETE'}
          busy={act.isPending}
          error={act.isError ? act.error : null}
          onConfirm={() => act.mutate(confirm)}
          onClose={() => setConfirm(null)}
        >
          {confirm === 'DELETE'
            ? 'A exclusão é lógica: o histórico fica guardado. Sites com documentos já em produção não podem ser excluídos.'
            : confirm === 'PACKAGE_READY'
              ? 'O primeiro documento fica disponível para o executor e o prazo de SLA começa a contar.'
              : 'Documentos ainda não iniciados voltam a esperar o pacote de entrada.'}
        </ConfirmDialog>
      )}
    </>
  );
}
