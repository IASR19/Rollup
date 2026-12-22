import { Box, Button, Link as MuiLink } from '@mui/material';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';

import { formatUsd } from '@/features/ai-admin/format';
import { percent, perDoc } from '@/features/ai-admin/format';
import { useAiFilters } from '@/features/ai-admin/filters';
import { cleanQuery, useAiFilterLabels } from '@/features/ai-admin/export';
import { filterQuery, useAiEffectiveness } from '@/features/ai-admin/queries';
import type { EffectivenessItem } from '@/features/ai-admin/types';
import { revisionLabel } from '@/features/projects/types';
import { formatDateShort, formatInt, plural } from '@/lib/format';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { StatsRail } from '@/shared/ui/Feedback';
import { Muted, Panel, PanelBody, Stack } from '@/shared/ui/Layout';
import { exportXlsx, fetchAllPages, sheet } from '@/shared/export/xlsx';
import { ExportButton } from '@/shared/ui/ExportButton';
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
  const labels = useAiFilterLabels(filters.values, filters.month, false);
  const onExport = async () => {
    const rows = await fetchAllPages<EffectivenessItem>('/ai-admin/effectiveness', cleanQuery(filterQuery(filters.values, false)));
    await exportXlsx(
      [
        sheet({
          name: 'Documentos analisados',
          rows,
          columns: [
            { header: 'Site', value: (r) => r.siteCode, width: 13 },
            { header: 'Tipo de atividade', value: (r) => r.typeName, width: 22 },
            { header: 'Revisão', value: (r) => revisionLabel(r.revision), width: 9 },
            { header: 'Executor', value: (r) => r.partnerName, width: 24 },
            { header: 'Empresa', value: (r) => r.companyName ?? 'Sem empresa', width: 22 },
            { header: 'Data', value: (r) => r.finishedAt, format: 'datetime', width: 17 },
            { header: 'Ajustes importantes', value: (r) => r.important, format: 'int', width: 12 },
            { header: 'Ajustes recomendados', value: (r) => r.recommended, format: 'int', width: 12 },
            { header: 'Entrega automática', value: (r) => r.autoDelivered, width: 12 },
            { header: 'Custo (US$)', value: (r) => r.costMicroUsd / 1_000_000, format: 'number', width: 12 },
          ],
        }),
      ],
      { fileName: 'ia-efetividade', title: 'IA · Efetividade (documentos analisados)', filters: labels },
    );
  };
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
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <ExportButton disabled={!result.data?.total} onExport={onExport} />
      </Box>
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
