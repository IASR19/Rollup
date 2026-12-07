import { Box, Button, ButtonBase, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, FileSpreadsheet, History, X } from 'lucide-react';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';

import { MonthBar, PoBars, SeriesLegend, StageFunnel, UfBars } from '@/features/pmo/charts';
import { PmtsDialog, PoChip } from '@/features/pmo/PmtsDialog';
import { readPmoWorkbook } from '@/features/pmo/read';
import { PmoSheetError } from '@/features/pmo/sheet';
import {
  type Bucket,
  EMPTY_FILTERS,
  lightTone,
  type PmoFilters,
  type PmoImportResult,
  type PmoImportRow,
  type PmoPullResult,
  type PmoSite,
  type PmoStatus,
  type PmoSummary,
  STATUS_LABEL,
} from '@/features/pmo/types';
import { useProjects } from '@/features/projects/queries';
import { formatDateShort, formatInt, formatMonth, plural, todayLocal } from '@/lib/format';
import { api, errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatsRail, StatusChip } from '@/shared/ui/Feedback';
import { SelectInput, TextInput } from '@/shared/ui/Fields';
import { PageHeading, Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { Pager } from '@/shared/ui/Pager';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

const PAGE_SIZE = 50;
const STATUS_TONE: Record<PmoStatus, 'neutral' | 'yellow' | 'green'> = { NEW: 'neutral', UPDATED: 'yellow', SYNCED: 'green' };

const options = (buckets: Bucket[] | undefined, label = (k: string) => k) =>
  (buckets ?? []).filter((b) => b.key).map((b) => ({ value: b.key!, label: `${label(b.key!)} (${formatInt(b.total)})` }));

const muted = (text: string) => (
  <Box component="span" sx={{ color: tokens.muted }}>
    {text}
  </Box>
);

/**
 * Painel PMO (admin): the daily PMO spreadsheet in numbers — goal per month, rollout funnel,
 * purchase orders — and the PMTS list, from which the admin brings sites into a project (new
 * ones, or ones whose data changed since they were brought).
 */
export default function PmoPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const projects = useProjects();
  const fileInput = useRef<HTMLInputElement>(null);
  const [filters, setFilters] = useState<PmoFilters>(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [projectId, setProjectId] = useState('');
  const [status, setStatus] = useState<PmoStatus | ''>('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<PmoSite | null>(null);
  const [phase, setPhase] = useState<'' | 'reading' | 'sending'>('');
  const [imported, setImported] = useState<(PmoImportResult & { fileName: string }) | null>(null);
  const [pulled, setPulled] = useState<PmoPullResult | null>(null);
  const [history, setHistory] = useState(false);
  const currentMonth = todayLocal().slice(0, 7);

  const set = (key: keyof PmoFilters, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
    setSelected(new Set());
  };
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== filters.search) set('search', search.trim());
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = useMemo(() => {
    const q: Record<string, string> = {};
    for (const [k, v] of Object.entries(filters)) if (v) q[k] = v;
    if (projectId) q.projectId = projectId;
    return q;
  }, [filters, projectId]);
  const listQuery = { ...query, ...(status && projectId ? { status } : {}), page: String(page), pageSize: String(PAGE_SIZE) };

  const summary = useQuery({
    queryKey: ['pmo', 'summary', query],
    queryFn: () => api.get<PmoSummary>('/pmo/summary', query),
    placeholderData: keepPreviousData,
  });
  const list = useQuery({
    queryKey: ['pmo', 'sites', listQuery],
    queryFn: () => api.get<{ items: PmoSite[]; total: number }>('/pmo/sites', listQuery),
    placeholderData: keepPreviousData,
  });
  // Filter options come from the whole sheet, so choosing one value does not hide the others.
  const all = useQuery({ queryKey: ['pmo', 'summary', {}], queryFn: () => api.get<PmoSummary>('/pmo/summary') });
  const opts = all.data ?? summary.data;
  const imports = useQuery({ queryKey: ['pmo', 'imports'], queryFn: () => api.get<PmoImportRow[]>('/pmo/imports'), enabled: history });

  const selectAll = useMutation({
    mutationFn: () => api.get<string[]>('/pmo/sites/ids', { ...query, ...(status ? { status } : {}) }),
    onSuccess: (ids) => setSelected(new Set(ids)),
  });
  const pull = useMutation({
    mutationFn: () => api.post<PmoPullResult>('/pmo/pull', { projectId, ids: [...selected] }),
    onSuccess: async (res) => {
      setPulled(res);
      setSelected(new Set());
      await Promise.all(['pmo', 'sites', 'projects'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
    },
  });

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
      setSelected(new Set());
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

  const columns: Column<PmoSite>[] = [
    {
      key: 'pmts',
      header: 'PMTS',
      primary: true,
      render: (r) => (
        <CellTitle
          title={`${r.pmts}${r.siteCode ? ` · ${r.siteCode}` : ''}`}
          sub={[r.name, [r.city, r.uf].filter(Boolean).join('/')].filter(Boolean).join(' — ')}
        />
      ),
    },
    {
      key: 'kind',
      header: 'Tipo',
      render: (r) => <CellTitle title={r.kind ?? '—'} sub={r.scope.pmtsType} />,
    },
    { key: 'meta', header: 'Meta', render: (r) => (r.metaMonth ? <Box component="strong" sx={{ color: r.metaMonth === currentMonth ? tokens.ink : undefined }}>{formatMonth(r.metaMonth)}</Box> : muted('Sem meta')) },
    {
      key: 'stage',
      header: 'Etapa',
      render: (r) => (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, alignItems: { xs: 'flex-end', sm: 'flex-start' } }}>
          <span>{r.stage ?? '—'}</span>
          {(r.light || r.daysInStage !== null) && (
            <StatusChip label={[r.light?.toLowerCase(), r.daysInStage !== null ? `${r.daysInStage} d` : null].filter(Boolean).join(' · ')} tone={lightTone(r.light)} />
          )}
        </Box>
      ),
    },
    { key: 'po', header: 'PO projeto', render: (r) => <PoChip value={r.poProject} /> },
    {
      key: 'scope',
      header: 'Escopo',
      hideOnMobile: true,
      render: (r) => (
        <Box sx={{ fontSize: 12.5, lineHeight: 1.45, maxWidth: 260 }}>
          {r.scope.existingTechnologies && (
            <div>
              <Box component="span" sx={{ color: tokens.muted }}>Tem: </Box>
              {r.scope.existingTechnologies}
            </div>
          )}
          {(r.scope.technology || r.scope.frequencies) && (
            <div>
              <Box component="span" sx={{ color: tokens.muted }}>Instala: </Box>
              {[r.scope.technology, r.scope.frequencies].filter(Boolean).join(' · ')}
            </div>
          )}
        </Box>
      ),
    },
    {
      key: 'project',
      header: project ? project.name : 'Projetos',
      render: (r) =>
        r.status ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, alignItems: { xs: 'flex-end', sm: 'flex-start' } }}>
            <StatusChip label={STATUS_LABEL[r.status]} tone={STATUS_TONE[r.status]} />
            {r.changes.length > 0 && <Box sx={{ fontSize: 12, color: tokens.muted, maxWidth: 220 }}>{r.changes.join(', ')}</Box>}
          </Box>
        ) : r.projects.length ? (
          r.projects.map((p) => p.name).join(', ')
        ) : (
          muted('—')
        ),
    },
  ];

  const busy = phase !== '';
  const anyFilter = Object.values(filters).some(Boolean);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <PageHeading
        eyebrow="Planilha do PMO"
        title="Painel PMO"
        subtitle={
          s?.lastImport
            ? `Dados de ${s.lastImport.fileName}, importada em ${formatDateShort(s.lastImport.createdAt)}${s.lastImport.by ? ` por ${s.lastImport.by}` : ''}.`
            : 'Importe a planilha diária do PMO para ver os números e trazer os sites para um projeto.'
        }
        actions={
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button variant="outline" startIcon={<History size={16} />} onClick={() => setHistory(true)}>
              Histórico
            </Button>
            <Button variant="cta" startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <FileSpreadsheet size={16} />} disabled={busy} onClick={() => fileInput.current?.click()}>
              {phase === 'reading' ? 'Lendo a planilha…' : phase === 'sending' ? 'Enviando…' : 'Importar planilha'}
            </Button>
            <input ref={fileInput} type="file" accept=".xlsm,.xlsx" hidden onChange={onFile} />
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

      {summary.isPending ? (
        <LoadingBlock />
      ) : summary.isError ? (
        <ErrorBlock error={summary.error} onRetry={() => summary.refetch()} />
      ) : !s?.lastImport ? (
        <Panel>
          <EmptyState
            title="Nenhuma planilha importada ainda."
            action={
              <Button variant="cta" startIcon={<ArrowDownToLine size={16} />} onClick={() => fileInput.current?.click()} disabled={busy}>
                Importar a planilha do PMO
              </Button>
            }
          >
            Use sempre o mesmo modelo (aba BASE). A cada importação o painel mostra o que mudou e você traz para o projeto só o que é novo ou foi atualizado.
          </EmptyState>
        </Panel>
      ) : (
        <>
          <MonthBar months={s.months} value={filters.metaMonth} current={currentMonth} onChange={(m) => set('metaMonth', m)} />

          <StatsRail
            items={[
              { label: 'PMTS', value: formatInt(s.totals.total), sub: `SN ${formatInt(s.totals.sn)} · AS ${formatInt(s.totals.as)}` },
              { label: `Meta de ${formatMonth(currentMonth)}`, value: formatInt(thisMonth?.total ?? 0), sub: thisMonth ? `SN ${formatInt(thisMonth.sn)} · AS ${formatInt(thisMonth.as)}` : 'nenhum PMTS' },
              {
                label: 'Com PO de projeto',
                value: formatInt(poProject?.ok ?? 0),
                sub: poProject ? `${formatInt(poProject.nok)} sem PO · ${formatInt(poProject.none)} sem informação` : undefined,
              },
              { label: 'Mudaram na última importação', value: formatInt(s.totals.recent), sub: s.totals.outOfSheet ? `${formatInt(s.totals.outOfSheet)} saíram da planilha` : 'novos ou alterados' },
            ]}
          />

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1.35fr 1fr' }, gap: 3, alignItems: 'start' }}>
            <Panel>
              <PanelHead title="Funil do rollout" subtitle="Em que etapa cada PMTS está. Clique numa etapa para filtrar." actions={<SeriesLegend />} />
              <PanelBody>
                <StageFunnel stages={s.stages} value={filters.stage} onChange={(v) => set('stage', v)} />
              </PanelBody>
            </Panel>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <Panel>
                <PanelHead title="Pedidos de compra" subtitle="Clique em OK ou Sem PO do projeto para filtrar." />
                <PanelBody>
                  <PoBars po={s.po} value={filters.poProject} onChange={(v) => set('poProject', v)} />
                </PanelBody>
              </Panel>
              <Panel>
                <PanelHead title="Por UF" actions={<SeriesLegend />} />
                <PanelBody>
                  <UfBars ufs={s.ufs} value={filters.uf} onChange={(v) => set('uf', v)} />
                </PanelBody>
              </Panel>
            </Box>
          </Box>

          <Panel>
            <PanelHead
              title="PMTS"
              subtitle="Escolha o projeto para ver o que é novo, o que mudou desde que foi trazido e o que já está em dia."
              actions={
                anyFilter ? (
                  <Button
                    variant="link"
                    onClick={() => {
                      setFilters(EMPTY_FILTERS);
                      setSearch('');
                      setPage(1);
                      setSelected(new Set());
                    }}
                  >
                    Limpar filtros
                  </Button>
                ) : undefined
              }
            />
            <PanelBody>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, gap: 2 }}>
                <SelectInput
                  label="Comparar com o projeto"
                  value={projectId}
                  placeholder="Nenhum"
                  options={[{ value: '', label: 'Nenhum' }, ...(projects.data?.items ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: p.name }))]}
                  onValueChange={(v) => {
                    setProjectId(v);
                    setStatus('');
                    setPage(1);
                    setSelected(new Set());
                  }}
                />
                <TextInput label="Buscar" placeholder="PMTS, sigla, nome ou cidade" value={search} onValueChange={setSearch} />
                <SelectInput label="Tipo" value={filters.kind} placeholder="SN e AS" options={[{ value: '', label: 'SN e AS' }, { value: 'SN', label: 'SN · site novo' }, { value: 'AS', label: 'AS · site existente' }]} onValueChange={(v) => set('kind', v)} />
                <SelectInput label="Etapa" value={filters.stage} placeholder="Todas" options={[{ value: '', label: 'Todas' }, ...options(opts?.stages)]} onValueChange={(v) => set('stage', v)} />
                <SelectInput label="UF" value={filters.uf} placeholder="Todas" options={[{ value: '', label: 'Todas' }, ...options(opts?.ufs)]} onValueChange={(v) => set('uf', v)} />
                <SelectInput label="Regional" value={filters.region} placeholder="Todas" options={[{ value: '', label: 'Todas' }, ...options(opts?.regions)]} onValueChange={(v) => set('region', v)} />
                <SelectInput
                  label="PO de projeto"
                  value={filters.poProject}
                  placeholder="Todos"
                  options={[
                    { value: '', label: 'Todos' },
                    { value: 'OK', label: 'OK' },
                    { value: 'NOK', label: 'Sem PO' },
                    { value: 'none', label: 'Não informado' },
                  ]}
                  onValueChange={(v) => set('poProject', v)}
                />
                <SelectInput label="Tipo de PMTS" value={filters.pmtsType} placeholder="Todos" options={[{ value: '', label: 'Todos' }, ...options(opts?.pmtsTypes)]} onValueChange={(v) => set('pmtsType', v)} />
                <SelectInput label="Onda" value={filters.reference} placeholder="Todas" options={[{ value: '', label: 'Todas' }, ...options(opts?.references)]} onValueChange={(v) => set('reference', v)} />
                <SelectInput label="Farol da etapa" value={filters.light} placeholder="Todos" options={[{ value: '', label: 'Todos' }, ...options(opts?.lights, (k) => k.toLowerCase())]} onValueChange={(v) => set('light', v)} />
                <SelectInput label="Empresa do projeto" value={filters.projectVendor} placeholder="Todas" options={[{ value: '', label: 'Todas' }, ...options(opts?.vendors)]} onValueChange={(v) => set('projectVendor', v)} />
                <SelectInput
                  label="Mostrar"
                  value={filters.recent ? 'recent' : filters.inSheet}
                  placeholder="Na planilha"
                  options={[
                    { value: '', label: 'Na planilha' },
                    { value: 'recent', label: 'Só os que mudaram na última importação' },
                    { value: 'no', label: 'Os que saíram da planilha' },
                    { value: 'all', label: 'Todos' },
                  ]}
                  onValueChange={(v) => {
                    setFilters((f) => ({ ...f, recent: v === 'recent' ? 'true' : '', inSheet: v === 'recent' ? '' : v }));
                    setPage(1);
                    setSelected(new Set());
                  }}
                />
              </Box>
            </PanelBody>

            {projectId && s.status && (
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', px: { xs: 2, sm: 3 }, pb: 2 }} role="group" aria-label="Situação no projeto">
                {(['', 'NEW', 'UPDATED', 'SYNCED'] as const).map((k) => {
                  const active = status === k;
                  const count = k ? s.status![k] : s.status!.NEW + s.status!.UPDATED + s.status!.SYNCED;
                  return (
                    <ButtonBase
                      key={k || 'all'}
                      aria-pressed={active}
                      onClick={() => {
                        setStatus(k);
                        setPage(1);
                        setSelected(new Set());
                      }}
                      sx={{
                        px: 1.5,
                        py: 0.75,
                        borderRadius: 99,
                        fontSize: 13,
                        fontWeight: 600,
                        border: `1px solid ${active ? tokens.ink : tokens.line}`,
                        background: active ? tokens.ink : tokens.white,
                        color: active ? tokens.white : tokens.ink,
                        '&:focus-visible': { outline: `2px solid ${tokens.primary}`, outlineOffset: 2 },
                      }}
                    >
                      {k ? STATUS_LABEL[k] : 'Todos'} · {formatInt(count)}
                    </ButtonBase>
                  );
                })}
              </Box>
            )}

            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                flexWrap: 'wrap',
                px: { xs: 2, sm: 3 },
                py: 1.5,
                minHeight: 52,
                borderTop: `1px solid ${tokens.lineSoft}`,
                background: selected.size ? tokens.highlight : undefined,
              }}
            >
              {!projectId ? (
                <Box sx={{ fontSize: 13, color: tokens.muted }}>Para trazer PMTS para um projeto, escolha o projeto acima.</Box>
              ) : (
                <>
                  <Box component="strong" sx={{ fontSize: 14, mr: 0.5 }}>
                    {selected.size ? plural(selected.size, 'selecionado', 'selecionados') : 'Nenhum selecionado'}
                  </Box>
                  <Button variant="link" onClick={() => selectAll.mutate()} disabled={selectAll.isPending}>
                    Selecionar todos os novos e com atualização
                  </Button>
                  {selected.size > 0 && (
                    <Button variant="link" onClick={() => setSelected(new Set())}>
                      Limpar seleção
                    </Button>
                  )}
                  <Box sx={{ flex: 1 }} />
                  <Button
                    variant="cta"
                    disabled={!selected.size || pull.isPending}
                    startIcon={pull.isPending ? <CircularProgress size={14} color="inherit" /> : <ArrowDownToLine size={16} />}
                    onClick={() => pull.mutate()}
                  >
                    Trazer para {project?.name ?? 'o projeto'}
                  </Button>
                </>
              )}
            </Box>
            {selectAll.isSuccess && selectAll.data.length === 0 && (
              <Box sx={{ px: { xs: 2, sm: 3 }, pb: 1.5, fontSize: 13, color: tokens.muted }}>Nada novo nem atualizado com estes filtros: tudo em dia neste projeto.</Box>
            )}
            {selectAll.isError && (
              <Box sx={{ px: { xs: 2, sm: 3 }, pb: 1.5 }}>
                <Note tone="red">{errorMessage(selectAll.error)}</Note>
              </Box>
            )}
            {pull.isError && (
              <Box sx={{ px: { xs: 2, sm: 3 }, pb: 1.5 }}>
                <Note tone="red">{errorMessage(pull.error)}</Note>
              </Box>
            )}

            {list.isPending ? (
              <LoadingBlock />
            ) : list.isError ? (
              <ErrorBlock error={list.error} onRetry={() => list.refetch()} />
            ) : (
              <>
                <DataTable
                  ariaLabel="PMTS da planilha do PMO"
                  columns={columns}
                  rows={list.data.items}
                  rowKey={(r) => r.id}
                  onRowClick={setOpen}
                  selection={projectId ? { selected, onChange: setSelected, canSelect: (r) => r.status !== 'SYNCED' } : undefined}
                  empty={<EmptyState title="Nenhum PMTS com estes filtros." />}
                />
                <Pager page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />
              </>
            )}
          </Panel>
        </>
      )}

      {open && <PmtsDialog site={open} projectName={project?.name} onClose={() => setOpen(null)} />}
      {pulled && <PullResultDialog result={pulled} projectName={project?.name ?? ''} onClose={() => setPulled(null)} />}
      {history && <HistoryDialog rows={imports.data} loading={imports.isPending} onClose={() => setHistory(false)} />}
    </Box>
  );
}

function DialogTitleBar({ id, title, sub, onClose }: { id: string; title: string; sub?: string; onClose: () => void }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, mb: 2 }}>
      <Box>
        <Typography id={id} variant="h2" component="h2" sx={{ fontSize: 20 }}>
          {title}
        </Typography>
        {sub && <Typography sx={{ color: tokens.muted, fontSize: 13.5, mt: 0.5 }}>{sub}</Typography>}
      </Box>
      <IconButton aria-label="Fechar" onClick={onClose} size="small">
        <X size={18} />
      </IconButton>
    </Box>
  );
}

function PullResultDialog({ result, projectName, onClose }: { result: PmoPullResult; projectName: string; onClose: () => void }) {
  const lines = [
    result.created && plural(result.created, 'site novo criado', 'sites novos criados'),
    result.updated && plural(result.updated, 'site atualizado', 'sites atualizados'),
    result.alreadySynced && `${plural(result.alreadySynced, 'já estava em dia', 'já estavam em dia')} (ignorados)`,
    result.newTargets.length && `Metas criadas no projeto: ${result.newTargets.map((m) => formatMonth(m)).join(', ')}`,
  ].filter(Boolean);
  return (
    <Dialog open onClose={onClose} PaperProps={{ sx: { maxWidth: 560, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="pull-title">
      <DialogTitleBar id="pull-title" title={`Trazidos para ${projectName}`} sub={`${plural(result.linked, 'PMTS vinculado', 'PMTS vinculados')} ao projeto.`} onClose={onClose} />
      <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: 14, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        {lines.map((l) => (
          <li key={String(l)}>{l}</li>
        ))}
      </Box>
      {result.errors.length > 0 && (
        <Note tone="yellow" sx={{ mt: 2 }}>
          {plural(result.errors.length, 'PMTS ficou de fora', 'PMTS ficaram de fora')} (corrija na planilha do PMO e importe de novo):
          <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
            {result.errors.slice(0, 30).map((e) => (
              <li key={e.pmts}>
                <strong>{e.pmts}</strong>: {e.messages.join(' ')}
              </li>
            ))}
          </Box>
        </Note>
      )}
      <Typography sx={{ fontSize: 13, color: tokens.muted, mt: 2 }}>
        Os executores são atribuídos na aba Sites do projeto, como nos outros sites (filtre pela meta para ver os do mês).
      </Typography>
    </Dialog>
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
