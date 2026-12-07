import { Box, Button, CircularProgress, Dialog, Tab, Tabs } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, ChartColumnBig, FileSpreadsheet, History, Sheet } from 'lucide-react';
import { type ChangeEvent, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { useArea } from '@/context/area';
import { EsteiraChart, MonthBar, PoBars, SeriesLegend, StageFunnel, UfBars } from '@/features/pmo/charts';
import { ExcelPanel } from '@/features/pmo/ExcelPanel';
import { single } from '@/features/pmo/slicers';
import { DialogTitleBar, PmoSlicerBar, PmtsPicker } from '@/features/pmo/PmtsPicker';
import { readPmoWorkbook } from '@/features/pmo/read';
import { PmoSheetError } from '@/features/pmo/sheet';
import { NEXT_STEP_LABEL, NEXT_STEPS, type NextStep, type PmoImportResult, type PmoImportRow } from '@/features/pmo/types';
import { usePmtsPicker } from '@/features/pmo/usePmtsPicker';
import { useProjects } from '@/features/projects/queries';
import { formatDateShort, formatInt, formatMonth, plural, todayLocal } from '@/lib/format';
import { api, errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatsRail } from '@/shared/ui/Feedback';
import { SelectInput } from '@/shared/ui/Fields';
import { PageHeading, Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

/** Position of a next-step bucket (work order; the unknown one last). */
const order = (key: string | null) => (key ? NEXT_STEPS.indexOf(key as NextStep) : NEXT_STEPS.length);

/**
 * Painel PMO (admin): the daily PMO spreadsheet in numbers — goal per month, rollout funnel,
 * purchase orders — and the PMTS list, from which the admin brings sites into a project (new
 * ones, or ones whose data changed since they were brought).
 */
export default function PmoPage() {
  const qc = useQueryClient();
  // The PMO reads the panel; importing the sheet and bringing PMTS into a project are the admin's.
  const { canEdit } = useArea();
  const toast = useToast();
  const projects = useProjects();
  const fileInput = useRef<HTMLInputElement>(null);
  const [projectId, setProjectId] = useState('');
  const picker = usePmtsPicker(projectId);
  const { filters, set, setSlicer, summary } = picker;
  const [params, setParams] = useSearchParams();
  const excel = params.get('aba') === 'excel';
  const [phase, setPhase] = useState<'' | 'reading' | 'sending'>('');
  const [imported, setImported] = useState<(PmoImportResult & { fileName: string }) | null>(null);
  const [history, setHistory] = useState(false);
  const currentMonth = todayLocal().slice(0, 7);
  const imports = useQuery({ queryKey: ['pmo', 'imports'], queryFn: () => api.get<PmoImportRow[]>('/pmo/imports'), enabled: history });

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImported(null);
    try {
      setPhase('reading');
      const { rows } = await readPmoWorkbook(file);
      setPhase('sending');
      const res = await api.post<PmoImportResult>('/pmo/imports', { fileName: file.name, rows });
      setImported({ ...res, fileName: file.name });
      picker.setSelected(new Set());
      await qc.invalidateQueries({ queryKey: ['pmo'] });
      toast(`Planilha importada: ${plural(res.total, 'PMTS', 'PMTS')}.`);
    } catch (err) {
      toast(err instanceof PmoSheetError ? err.message : errorMessage(err), 'error');
    } finally {
      setPhase('');
    }
  };

  const project = projects.data?.items.find((p) => p.id === projectId);
  const s = summary.data;
  const thisMonth = s?.months.find((m) => m.key === currentMonth);
  const poProject = s?.po.project;

  const busy = phase !== '';

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <PageHeading
        eyebrow="Planilha do PMO"
        title="Painel PMO"
        subtitle={
          s?.lastImport
            ? `Dados de ${s.lastImport.fileName}, importada em ${formatDateShort(s.lastImport.createdAt)}${s.lastImport.by ? ` por ${s.lastImport.by}` : ''}.`
            : canEdit
              ? 'Importe a planilha diária do PMO para ver os números e trazer os sites para um projeto.'
              : 'Os números aparecem aqui quando o admin importar a planilha diária do PMO.'
        }
        actions={
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button variant="outline" startIcon={<History size={16} />} onClick={() => setHistory(true)}>
              Histórico
            </Button>
            {canEdit && (
              <>
                <Button
                  variant="cta"
                  startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <FileSpreadsheet size={16} />}
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                  data-tour="pmo-import"
                >
                  {phase === 'reading' ? 'Lendo a planilha…' : phase === 'sending' ? 'Enviando…' : 'Importar planilha'}
                </Button>
                <input ref={fileInput} type="file" accept=".xlsm,.xlsx" hidden onChange={onFile} />
              </>
            )}
          </Box>
        }
      />

      {imported && (
        <Note tone="green">
          {imported.fileName}: {plural(imported.total, 'PMTS lido', 'PMTS lidos')} — {formatInt(imported.added)} novo(s), {formatInt(imported.changed)} com mudança,{' '}
          {formatInt(imported.unchanged)} sem mudança{imported.removed ? `, ${formatInt(imported.removed)} saíram da planilha` : ''}.
          {imported.repeated.length > 0 && ` PMTS repetidos (valeu a última linha): ${imported.repeated.slice(0, 10).join(', ')}${imported.repeated.length > 10 ? '…' : ''}.`}
        </Note>
      )}

      <Tabs
        value={excel ? 1 : 0}
        onChange={(_, v: number) => setParams(v === 1 ? { aba: 'excel' } : {}, { replace: true })}
        sx={{ mb: -1, borderBottom: `1px solid ${tokens.line}` }}
        aria-label="Visões do Painel PMO"
        data-tour="pmo-tabs"
      >
        <Tab label="Visão do Rollup" icon={<ChartColumnBig size={15} />} iconPosition="start" />
        <Tab label="Como no Excel" icon={<Sheet size={15} />} iconPosition="start" />
      </Tabs>

      {excel ? (
        <ExcelPanel />
      ) : summary.isPending ? (
        <LoadingBlock />
      ) : summary.isError ? (
        <ErrorBlock error={summary.error} onRetry={() => summary.refetch()} />
      ) : !s?.lastImport ? (
        <Panel>
          <EmptyState
            title="Nenhuma planilha importada ainda."
            action={
              canEdit && (
                <Button variant="cta" startIcon={<ArrowDownToLine size={16} />} onClick={() => fileInput.current?.click()} disabled={busy}>
                  Importar a planilha do PMO
                </Button>
              )
            }
          >
            Use sempre o mesmo modelo (aba BASE). A cada importação o painel mostra o que mudou e você traz para o projeto só o que é novo ou foi atualizado.
          </EmptyState>
        </Panel>
      ) : (
        <>
          <PmoSlicerBar picker={picker} />

          <MonthBar months={s.months} value={single(filters.slicers.metaMonth)} current={currentMonth} onChange={(m) => setSlicer('metaMonth', m ? [m] : [])} />

          <StatsRail
            items={[
              {
                label: filters.cut === 'all' ? 'PMTS (BASE inteira)' : 'PMTS no Painel',
                value: formatInt(s.totals.total),
                sub: `SN ${formatInt(s.totals.sn)} · AS ${formatInt(s.totals.as)}${
                  filters.cut !== 'all' && s.totals.outOfPanel ? ` · ${formatInt(s.totals.outOfPanel)} da BASE fora do recorte` : ''
                }`,
              },
              {
                label: `Meta de ${formatMonth(currentMonth)}`,
                value: formatInt(thisMonth?.total ?? 0),
                sub: thisMonth ? `SN ${formatInt(thisMonth.sn)} · AS ${formatInt(thisMonth.as)}` : 'nenhum PMTS',
              },
              {
                label: 'Com PO de projeto',
                value: formatInt(poProject?.ok ?? 0),
                sub: poProject ? `${formatInt(poProject.nok)} sem PO · ${formatInt(poProject.none)} sem informação` : undefined,
              },
              {
                label: 'Mudaram na última importação',
                value: formatInt(s.totals.recent),
                sub: s.totals.outOfSheet ? `${formatInt(s.totals.outOfSheet)} saíram da planilha` : 'novos ou alterados',
              },
            ]}
          />

          <Panel>
            <PanelHead
              title="Esteira (como no Painel da planilha)"
              subtitle={`Por etapa: quantos sites já passaram e quantos estão parados nela, com as mesmas regras do Painel do PMO. ${
                filters.cut === 'all' ? 'Contando a BASE inteira, não só o recorte do Painel.' : 'Conta só o recorte do Painel (abas SN e AS da planilha).'
              }`}
            />
            <PanelBody>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {(['SN', 'AS'] as const)
                  .filter((k) => !filters.kind || filters.kind === k)
                  .map((k) => (
                    <Box key={k}>
                      <Box sx={{ fontSize: 13, fontWeight: 800, color: tokens.ink, mb: 1 }}>
                        {k === 'SN' ? 'SN · site novo' : 'AS · site existente'}
                        <Box component="span" sx={{ color: tokens.muted, fontWeight: 500 }}>
                          {' '}
                          · {plural(s.esteira[k][0]?.ok ?? 0, 'site no escopo', 'sites no escopo')}
                        </Box>
                      </Box>
                      <EsteiraChart kind={k} stages={s.esteira[k]} />
                    </Box>
                  ))}
              </Box>
            </PanelBody>
          </Panel>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1.35fr 1fr' }, gap: 3, alignItems: 'start' }}>
            <Panel>
              <PanelHead title="Funil do rollout" subtitle="Em que etapa cada PMTS está. Clique numa etapa para filtrar." actions={<SeriesLegend />} />
              <PanelBody>
                <StageFunnel stages={s.stages} value={filters.stage} onChange={(v) => set('stage', v)} />
              </PanelBody>
            </Panel>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <Panel>
                <PanelHead title="O que falta para nós" subtitle="Pelas validações da planilha (WR enviado, WR aprovado, PPI). Clique para filtrar." actions={<SeriesLegend />} />
                <PanelBody>
                  <StageFunnel
                    stages={[...s.nextSteps].sort((a, b) => order(a.key) - order(b.key))}
                    value={filters.nextStep}
                    onChange={(v) => set('nextStep', v)}
                    labelOf={(k) => NEXT_STEP_LABEL[k as NextStep] ?? k}
                    emptyLabel="Não dá para saber"
                  />
                </PanelBody>
              </Panel>
              <Panel>
                <PanelHead title="Pedidos de compra" subtitle="Clique em OK ou Sem PO do projeto para filtrar." />
                <PanelBody>
                  <PoBars po={s.po} value={filters.poProject} onChange={(v) => set('poProject', v)} />
                </PanelBody>
              </Panel>
              <Panel>
                <PanelHead title="Por UF" actions={<SeriesLegend />} />
                <PanelBody>
                  <UfBars ufs={s.ufs} value={single(filters.slicers.uf)} onChange={(v) => setSlicer('uf', v ? [v] : [])} />
                </PanelBody>
              </Panel>
            </Box>
          </Box>

          <PmtsPicker
            picker={picker}
            projectName={project?.name}
            subtitle={canEdit ? 'Escolha o projeto para ver o que é novo, o que mudou desde que foi trazido e o que já está em dia.' : undefined}
            projectSelect={
              canEdit && (
                <SelectInput
                  label="Comparar com o projeto"
                  value={projectId}
                  placeholder="Nenhum"
                  options={[{ value: '', label: 'Nenhum' }, ...(projects.data?.items ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: p.name }))]}
                  onValueChange={setProjectId}
                />
              )
            }
          />
        </>
      )}

      {history && <HistoryDialog rows={imports.data} loading={imports.isPending} onClose={() => setHistory(false)} />}
    </Box>
  );
}

function HistoryDialog({ rows, loading, onClose }: { rows: PmoImportRow[] | undefined; loading: boolean; onClose: () => void }) {
  const columns: Column<PmoImportRow>[] = [
    { key: 'file', header: 'Planilha', primary: true, render: (r) => <CellTitle title={r.fileName} sub={`${formatDateShort(r.createdAt)}${r.by ? ` · ${r.by}` : ''}`} /> },
    { key: 'total', header: 'PMTS', align: 'right', render: (r) => formatInt(r.total) },
    { key: 'added', header: 'Novos', align: 'right', render: (r) => formatInt(r.added) },
    { key: 'changed', header: 'Mudaram', align: 'right', render: (r) => formatInt(r.changed) },
    { key: 'removed', header: 'Saíram', align: 'right', render: (r) => formatInt(r.removed) },
  ];
  return (
    <Dialog open onClose={onClose} PaperProps={{ sx: { maxWidth: 720, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="history-title">
      <DialogTitleBar id="history-title" title="Importações da planilha" sub="As 20 mais recentes." onClose={onClose} />
      {loading ? <LoadingBlock /> : <DataTable ariaLabel="Importações" columns={columns} rows={rows ?? []} rowKey={(r) => r.id} />}
    </Dialog>
  );
}
