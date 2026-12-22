import { Box, Button, InputAdornment, OutlinedInput } from '@mui/material';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useAuth } from '@/context/AuthContext';
import { useMyActivities, useMySummary } from '@/features/activities/queries';
import type { ActivityCard } from '@/features/activities/types';
import { revisionLabel, STATE_LABEL, STATE_TONE } from '@/features/projects/types';
import { demoActivity, isDemo } from '@/features/tour/demo';
import { useTour } from '@/features/tour/TourContext';
import { formatDay, formatInt } from '@/lib/format';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatsRail, StatusChip } from '@/shared/ui/Feedback';
import { PageHeading, Panel } from '@/shared/ui/Layout';
import { exportXlsx, sheet } from '@/shared/export/xlsx';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

type View = 'open' | 'overdue' | 'delivered' | 'all';

const VIEWS: { key: View; label: string }[] = [
  { key: 'open', label: 'Para fazer' },
  { key: 'overdue', label: 'Atrasadas' },
  { key: 'delivered', label: 'Em revisão' },
  { key: 'all', label: 'Todas' },
];

const columns: Column<ActivityCard>[] = [
  {
    key: 'site',
    header: 'Site',
    primary: true,
    render: (a) => (
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        {isDemo(a) && <StatusChip label="Exemplo" tone="lime" sx={{ flexShrink: 0 }} />}
        <CellTitle title={`${a.site.siteCode} · ${a.deliverable.name}`} sub={[a.site.name, a.site.city ? `${a.site.city}/${a.site.uf}` : a.site.uf].filter(Boolean).join(' — ')} />
      </Box>
    ),
  },
  { key: 'project', header: 'Projeto', render: (a) => a.project.name },
  {
    key: 'state',
    header: 'Situação',
    render: (a) => (
      <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
        <StatusChip label={STATE_LABEL[a.state]} tone={STATE_TONE[a.state]} />
        {a.column && <StatusChip label={a.column.title} tone="neutral" />}
        {a.reworkSource && ['TODO', 'IN_PROGRESS'].includes(a.state) && <StatusChip label={a.reworkSource === 'CLIENT' ? 'Devolvido pelo cliente' : 'Reprovado'} tone="red" />}
        {a.state === 'TODO' && !a.packageReady && <StatusChip label="Aguardando pacote" tone="yellow" />}
        {a.state === 'IN_PROGRESS' && !a.deliveryReleased && <StatusChip label="Entrega ainda não liberada" tone="neutral" />}
      </Box>
    ),
  },
  { key: 'rev', header: 'Revisão', render: (a) => revisionLabel(a.revision) },
  {
    key: 'due',
    header: 'Prazo',
    render: (a) => (
      <Box component="span" sx={{ color: a.overdue ? tokens.danger : undefined, fontWeight: a.overdue ? 700 : undefined, whiteSpace: 'nowrap' }}>
        {formatDay(a.dueDate)}
        {a.overdue ? ' · atrasado' : ''}
      </Box>
    ),
  },
  { key: 'forecast', header: 'Sua previsão', render: (a) => formatDay(a.forecastDate), hideOnMobile: true },
];

function exportMine(rows: ActivityCard[], view: View, search: string, truncated: { limit: number } | null) {
  return exportXlsx(
    [
      sheet({
        name: 'Minhas atividades',
        rows,
        columns: [
          { header: 'Sigla do site', value: (a) => a.site.siteCode, width: 13 },
          { header: 'Código do cliente', value: (a) => a.site.clientCode, width: 16 },
          { header: 'Nome do site', value: (a) => a.site.name, width: 26 },
          { header: 'Cidade', value: (a) => a.site.city, width: 18 },
          { header: 'UF', value: (a) => a.site.uf, width: 6 },
          { header: 'Projeto', value: (a) => a.project.name, width: 20 },
          { header: 'Documento', value: (a) => a.deliverable.name, width: 22 },
          { header: 'Situação', value: (a) => STATE_LABEL[a.state], width: 20 },
          { header: 'Revisão', value: (a) => revisionLabel(a.revision), width: 9 },
          {
            header: 'Sinais',
            value: (a) =>
              [
                a.reworkSource && !['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'].includes(a.state) ? (a.reworkSource === 'CLIENT' ? 'Devolvido pelo cliente' : 'Reprovado') : null,
                a.state === 'TODO' && !a.packageReady ? 'Aguardando pacote' : null,
                a.state === 'IN_PROGRESS' && !a.deliveryReleased ? 'Entrega ainda não liberada' : null,
                a.pendency ? `Pendência: ${a.pendency.title}` : null,
              ]
                .filter(Boolean)
                .join(', '),
            width: 30,
          },
          { header: 'Prazo', value: (a) => a.dueDate, format: 'day', width: 12 },
          { header: 'Atrasada', value: (a) => a.overdue, width: 10 },
          { header: 'Sua previsão', value: (a) => a.forecastDate, format: 'day', width: 13 },
          { header: 'Última entrega', value: (a) => a.lastDeliveredAt, format: 'datetime', width: 17 },
        ],
      }),
    ],
    {
      fileName: 'minhas-atividades',
      title: 'Minhas atividades',
      filters: [
        ['Visão', VIEWS.find((v) => v.key === view)?.label],
        ['Busca', search],
      ],
      note: truncated ? `Só as ${formatInt(truncated.limit)} primeiras atividades; use a busca para exportar as demais.` : undefined,
    },
  );
}

/** Partner home: the company's activities ordered by deadline. */
export default function PartnerHomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = (params.get('ver') as View | null) ?? 'open';
  const [search, setSearch] = useState(params.get('busca') ?? '');
  const summary = useMySummary();

  useEffect(() => {
    const t = setTimeout(() => {
      const next = new URLSearchParams(params);
      if (search.trim()) next.set('busca', search.trim());
      else next.delete('busca');
      if (next.toString() !== params.toString()) setParams(next, { replace: true });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = useMemo(() => {
    const q: Record<string, string> = {};
    if (view === 'open') q.open = 'true';
    if (view === 'overdue') q.overdue = 'true';
    if (view === 'delivered') q.state = 'DELIVERED';
    const busca = params.get('busca');
    if (busca) q.search = busca;
    return q;
  }, [view, params]);
  const list = useMyActivities(query);

  // While the tour explains this list and it is empty, a sample row (marked "Exemplo") stands in.
  const tour = useTour();
  const demo = useMemo(() => (tour?.activeSegment === 'activities' && list.data?.items.length === 0 ? [demoActivity()] : null), [tour?.activeSegment, list.data]);
  const rows = demo ?? list.data?.items ?? [];

  const s = summary.data;
  // The sample row is "A fazer": the counter shows it too, so the two do not contradict each other.
  const count = (k: 'BLOCKED' | 'ON_HOLD' | 'TODO' | 'IN_PROGRESS' | 'PENDING' | 'DELIVERED' | 'IN_REVIEW') => (s?.byState[k] ?? 0) + (demo && k === 'TODO' ? 1 : 0);

  return (
    <>
      <PageHeading eyebrow={user?.partner?.name} title="Minhas atividades" subtitle="Sites e documentos atribuídos a você, ordenados por prazo." />
      {s && (
        <StatsRail
          tour="partner-stats"
          sx={{ mb: 2.5 }}
          items={[
            { label: 'A fazer', value: formatInt(count('TODO')) },
            { label: 'Em andamento', value: formatInt(count('IN_PROGRESS')) },
            { label: 'Aguardando liberação', value: formatInt(count('BLOCKED')) },
            ...(count('ON_HOLD') ? [{ label: 'On hold', value: formatInt(count('ON_HOLD')) }] : []),
            ...(count('PENDING') ? [{ label: 'Com pendência', value: formatInt(count('PENDING')) }] : []),
            { label: 'Atrasadas', value: formatInt(s.overdue), color: s.overdue ? tokens.danger : undefined },
            { label: 'Em revisão Rollup', value: formatInt(count('DELIVERED') + count('IN_REVIEW')) },
          ]}
        />
      )}
      {s && s.rework > 0 && (
        <Note tone="red" sx={{ mb: 2 }}>
          {s.rework === 1 ? '1 documento voltou' : `${s.rework} documentos voltaram`} para correção. Eles aparecem em “Para fazer” com a etiqueta de reprovado.
        </Note>
      )}
      <Panel>
        <Box
          data-tour="partner-views"
          sx={{ display: 'flex', gap: 1.5, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', px: 2, py: 1.5, borderBottom: `1px solid ${tokens.line}` }}
        >
          <Box role="tablist" aria-label="Filtrar atividades" sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
            {VIEWS.map((v) => (
              <Button
                key={v.key}
                role="tab"
                aria-selected={view === v.key}
                size="small"
                variant={view === v.key ? 'contained' : 'text'}
                onClick={() => {
                  const next = new URLSearchParams(params);
                  next.set('ver', v.key);
                  setParams(next, { replace: true });
                }}
              >
                {v.label}
              </Button>
            ))}
          </Box>
          <OutlinedInput
            size="small"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar site ou cidade"
            inputProps={{ 'aria-label': 'Buscar site ou cidade' }}
            startAdornment={
              <InputAdornment position="start">
                <Search size={16} />
              </InputAdornment>
            }
            sx={{ width: { xs: '100%', sm: 260 } }}
          />
          <ExportButton
            disabled={!list.data?.items.length}
            onExport={() =>
              exportMine(list.data?.items ?? [], view, params.get('busca') ?? '', list.data?.truncated ? { limit: list.data.limit } : null)
            }
          />
        </Box>
        {list.isPending ? (
          <LoadingBlock />
        ) : list.isError ? (
          <ErrorBlock error={list.error} onRetry={() => list.refetch()} />
        ) : (
          <>
            <Box data-tour="partner-list">
              <DataTable
                ariaLabel="Minhas atividades"
                columns={columns}
                rows={rows}
                rowKey={(a) => a.id}
                // The sample row never opens anything (nor calls the server).
                onRowClick={(a) => {
                  if (!isDemo(a)) navigate(`/parceiro/atividades/${a.id}`);
                }}
                empty={
                  <EmptyState title={view === 'open' ? 'Nada para fazer agora.' : 'Nenhuma atividade nesta visão.'}>
                    {view === 'open' ? 'Quando o administrador distribuir um site para vocês, ele aparece aqui com o pacote de entrada e o prazo.' : undefined}
                  </EmptyState>
                }
              />
            </Box>
            {list.data.truncated && <Note sx={{ m: 2 }}>Mostrando as {formatInt(list.data.limit)} primeiras. Use a busca para encontrar as demais.</Note>}
          </>
        )}
      </Panel>
    </>
  );
}
