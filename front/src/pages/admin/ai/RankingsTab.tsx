import { Box } from '@mui/material';
import { useSearchParams } from 'react-router-dom';

import { useAiFilterLabels } from '@/features/ai-admin/export';
import { useAiFilters } from '@/features/ai-admin/filters';
import { excludedCaption, percent, perDoc } from '@/features/ai-admin/format';
import { useAiRankings } from '@/features/ai-admin/queries';
import type { RankedPerson, RankedTopic, RankingKind } from '@/features/ai-admin/types';
import { formatInt } from '@/lib/format';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { StatusChip } from '@/shared/ui/Feedback';
import { SelectInput } from '@/shared/ui/Fields';
import { Muted, Panel, PanelBody, Stack } from '@/shared/ui/Layout';
import { exportXlsx, sheet } from '@/shared/export/xlsx';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';

import { AiFilters } from './AiFilters';

const KINDS: { value: RankingKind; label: string }[] = [
  { value: 'topics', label: 'Erros mais comuns' },
  { value: 'worst', label: 'Quem mais erra' },
  { value: 'best', label: 'Quem mais acerta' },
];

const num = (v: number | string) => (
  <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums' }}>
    {v}
  </Box>
);

const TOPIC_COLUMNS: Column<RankedTopic>[] = [
  {
    key: 'topic',
    header: 'Tema',
    primary: true,
    render: (r) => (r.topic ? <strong>{r.topic}</strong> : <StatusChip label="sem tema" tone="neutral" />),
  },
  { key: 'section', header: 'Seção', render: (r) => r.section },
  { key: 'occ', header: 'Ocorrências', align: 'right', render: (r) => num(formatInt(r.occurrences)) },
  { key: 'docs', header: 'Documentos', align: 'right', render: (r) => num(formatInt(r.docs)) },
  { key: 'pct', header: '% dos documentos', align: 'right', render: (r) => num(percent(r.docsPct)) },
  { key: 'imp', header: 'Importantes', align: 'right', render: (r) => num(formatInt(r.important)) },
];

const PERSON_COLUMNS: Column<RankedPerson>[] = [
  { key: 'who', header: 'Executor', primary: true, render: (r) => <CellTitle title={r.partnerName} sub={r.companyName ?? 'Sem empresa'} /> },
  { key: 'docs', header: 'Documentos analisados', align: 'right', render: (r) => num(formatInt(r.docs)) },
  { key: 'imp', header: 'Importantes por documento', align: 'right', render: (r) => num(perDoc(r.importantPerDoc)) },
  { key: 'rec', header: 'Recomendados por documento', align: 'right', render: (r) => num(perDoc(r.recommendedPerDoc)) },
  { key: 'zero', header: 'Sem nenhum ajuste', align: 'right', render: (r) => num(percent(r.zeroPct)) },
];

function exportRanking(kind: RankingKind, items: RankedTopic[] | RankedPerson[], filters: [string, string][]) {
  const label = KINDS.find((k) => k.value === kind)!.label;
  const sheets =
    kind === 'topics'
      ? [
          sheet<RankedTopic>({
            name: label,
            rows: items as RankedTopic[],
            columns: [
              { header: 'Tema', value: (r) => r.topic ?? 'sem tema', width: 34 },
              { header: 'Seção', value: (r) => r.section, width: 22 },
              { header: 'Ocorrências', value: (r) => r.occurrences, format: 'int', width: 12 },
              { header: 'Documentos', value: (r) => r.docs, format: 'int', width: 12 },
              { header: '% dos documentos', value: (r) => r.docsPct, format: 'percent', width: 14 },
              { header: 'Importantes', value: (r) => r.important, format: 'int', width: 12 },
            ],
          }),
        ]
      : [
          sheet<RankedPerson>({
            name: label,
            rows: items as RankedPerson[],
            columns: [
              { header: 'Executor', value: (r) => r.partnerName, width: 26 },
              { header: 'Empresa', value: (r) => r.companyName ?? 'Sem empresa', width: 22 },
              { header: 'Documentos analisados', value: (r) => r.docs, format: 'int', width: 14 },
              { header: 'Importantes por documento', value: (r) => r.importantPerDoc, format: 'number', width: 16 },
              { header: 'Recomendados por documento', value: (r) => r.recommendedPerDoc, format: 'number', width: 16 },
              { header: 'Sem nenhum ajuste', value: (r) => r.zeroPct, format: 'percent', width: 14 },
            ],
          }),
        ];
  return exportXlsx(sheets, { fileName: `ia-ranking-${kind}`, title: `IA · Ranking · ${label}`, filters });
}

export default function RankingsTab() {
  const filters = useAiFilters();
  const [params, setParams] = useSearchParams();
  const raw = params.get('ranking');
  const kind: RankingKind = KINDS.some((k) => k.value === raw) ? (raw as RankingKind) : 'topics';
  const result = useAiRankings(kind, filters.values);
  const labels = useAiFilterLabels(filters.values, filters.month, kind === 'topics');
  const setKind = (v: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v === 'topics') next.delete('ranking');
        else next.set('ranking', v);
        return next;
      },
      { replace: true },
    );

  return (
    <Stack>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ width: 280, maxWidth: '100%' }}>
          <SelectInput label="Ranking" value={kind} onValueChange={setKind} options={KINDS} />
        </Box>
        <ExportButton disabled={!result.data?.items.length} onExport={() => exportRanking(kind, result.data!.items, labels)} />
      </Box>
      <AiFilters filters={filters} withPartner={kind === 'topics'} />
      {result.isPending ? (
        <LoadingBlock />
      ) : result.isError ? (
        <ErrorBlock error={result.error} onRetry={() => result.refetch()} />
      ) : kind === 'topics' ? (
        <Panel>
          <PanelBody flush>
            <DataTable
              ariaLabel="Erros mais comuns"
              columns={TOPIC_COLUMNS}
              rows={result.data.items as RankedTopic[]}
              rowKey={(r) => r.topicId ?? `sem-tema:${r.section}`}
              empty={<EmptyState title="Nenhuma sugestão neste filtro." />}
            />
          </PanelBody>
        </Panel>
      ) : (
        <People data={result.data as { items: RankedPerson[]; excluded: number; minDocs: number }} />
      )}
    </Stack>
  );
}

function People({ data }: { data: { items: RankedPerson[]; excluded: number; minDocs: number } }) {
  const caption = excludedCaption(data.excluded, data.minDocs);
  return (
    <>
      <Panel>
        <PanelBody flush>
          <DataTable
            ariaLabel="Executores"
            columns={PERSON_COLUMNS}
            rows={data.items}
            rowKey={(r) => r.partnerId}
            empty={<EmptyState title="Nenhum executor com documentos suficientes neste filtro." />}
          />
        </PanelBody>
      </Panel>
      {caption && <Muted small>{caption}</Muted>}
    </>
  );
}
