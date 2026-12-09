import { Box, Button, Link as MuiLink } from '@mui/material';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';

import { formatUsd } from '@/features/ai-admin/format';
import { percent, perDoc } from '@/features/ai-admin/format';
import { useAiFilters } from '@/features/ai-admin/filters';
import { useAiEffectiveness } from '@/features/ai-admin/queries';
import type { EffectivenessItem } from '@/features/ai-admin/types';
import { revisionLabel } from '@/features/projects/types';
import { formatDateShort, formatInt, plural } from '@/lib/format';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { StatsRail } from '@/shared/ui/Feedback';
import { Muted, Panel, PanelBody, Stack } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { AiFilters } from './AiFilters';

const COLUMNS: Column<EffectivenessItem>[] = [
  {
    key: 'site',
    header: 'Site',
    primary: true,
    render: (r) => (
      <MuiLink component={RouterLink} to={`/admin/atividades/${r.activityId}`} underline="hover" sx={{ fontWeight: 600 }}>
        {r.siteCode}
      </MuiLink>
    ),
  },
  { key: 'type', header: 'Tipo de atividade', render: (r) => r.typeName },
  { key: 'rev', header: 'Revisão', render: (r) => revisionLabel(r.revision) },
  { key: 'who', header: 'Executor', width: 220, render: (r) => <CellTitle title={r.partnerName ?? '—'} sub={r.companyName ?? 'Sem empresa'} /> },
  { key: 'date', header: 'Data', render: (r) => <Box component="span" sx={{ whiteSpace: 'nowrap' }}>{formatDateShort(r.finishedAt)}</Box> },
  {
    key: 'findings',
    // Short header: the long one squeezed the executor and cost columns.
    header: 'Ajustes (imp. / rec.)',
    align: 'right',
    render: (r) => (
      <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {r.important} / {r.recommended}
      </Box>
    ),
  },
  { key: 'auto', header: 'Entrega automática', render: (r) => (r.autoDelivered ? 'Sim' : 'Não') },
  { key: 'cost', header: 'Custo', align: 'right', render: (r) => <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{formatUsd(r.costMicroUsd)}</Box> },
];

export default function EffectivenessTab() {
  const filters = useAiFilters();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('pag')) || 1);
  const result = useAiEffectiveness(filters.values, page);
  const goTo = (p: number) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (p > 1) next.set('pag', String(p));
        else next.delete('pag');
        return next;
      },
      { replace: true },
    );

  return (
    <Stack>
      <AiFilters filters={filters} />
      {result.isPending ? (
        <LoadingBlock />
      ) : result.isError ? (
        <ErrorBlock error={result.error} onRetry={() => result.refetch()} />
      ) : (
        <>
          <Summary data={result.data.summary} />
          <Panel>
            <PanelBody flush>
              <DataTable
                ariaLabel="Documentos analisados"
                columns={COLUMNS}
                rows={result.data.items}
                rowKey={(r) => r.aiReviewId}
                empty={<EmptyState title="Nenhum documento analisado neste filtro." />}
              />
            </PanelBody>
          </Panel>
          <Pager page={result.data.page} pageSize={result.data.pageSize} total={result.data.total} onChange={goTo} />
        </>
      )}
    </Stack>
  );
}

function Summary({ data }: { data: { docs: number; avgFindings: number; avgImportant: number; zeroPct: number; failed: number; waived: number } }) {
  return (
    <>
      <StatsRail
        items={[
          { label: 'Ajustes por documento', value: perDoc(data.avgFindings), sub: 'importantes e recomendados' },
          { label: 'Só importantes', value: perDoc(data.avgImportant), sub: 'por documento' },
          { label: 'Sem nenhum ajuste', value: percent(data.zeroPct), sub: 'dos documentos analisados' },
          { label: 'Documentos analisados', value: formatInt(data.docs) },
        ]}
      />
      <Muted small>
        {plural(data.failed, 'falhou', 'falharam')} · {plural(data.waived, 'liberada', 'liberadas')} sem pré-revisão
      </Muted>
    </>
  );
}

function Pager({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <Box component="nav" aria-label="Paginação" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 1.5, color: tokens.muted, fontSize: 13 }}>
      <Button variant="outline" size="small" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Anterior
      </Button>
      <span>
        Página {page} de {pages}
      </span>
      <Button variant="outline" size="small" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        Próxima
      </Button>
    </Box>
  );
}
