import { Box, Button, ButtonBase, CircularProgress, Dialog, IconButton, Tooltip, Typography } from '@mui/material';
import { ArrowDownToLine, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { formatInt, formatMonth, plural, todayLocal } from '@/lib/format';
import { errorMessage } from '@/shared/api/client';
import { CellTitle, type Column, DataTable } from '@/shared/ui/DataTable';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { SelectInput, TextInput } from '@/shared/ui/Fields';
import { Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { Pager } from '@/shared/ui/Pager';
import { ExportButton } from '@/shared/ui/ExportButton';
import { EmptyState, ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { ExecutiveProjectMark } from './ExecutiveProjectMark';
import { exportPmts } from './export';
import { PmtsDialog, PoChip } from './PmtsDialog';
import { SlicerStrip } from './Slicer';
import { anySlicer } from './slicers';
import {
  BOARD_DOC_LABEL,
  BOARD_DOCS,
  BOARD_FILTER,
  type BoardDoc,
  type Bucket,
  EXECUTIVE_LABEL,
  EXECUTIVE_STATUSES,
  INTERNAL_HELP,
  INTERNAL_STATUSES,
  INTERNAL_TONE,
  type InternalStatus,
  internalLabel,
  lightTone,
  NEXT_STEP_LABEL,
  NEXT_STEP_TONE,
  NEXT_STEPS,
  type PmoPullResult,
  type PmoSite,
  type PmoStatus,
  STATUS_LABEL,
} from './types';
import { PMTS_PAGE_SIZE, type PmtsPickerState } from './usePmtsPicker';
import { SKIP_ROW_BACKGROUND, WorkMark } from './WorkDecision';

const STATUS_TONE: Record<PmoStatus, 'neutral' | 'yellow' | 'green'> = { NEW: 'neutral', UPDATED: 'yellow', SYNCED: 'green' };

const options = (buckets: Bucket[] | undefined, label = (k: string) => k) =>
  (buckets ?? []).filter((b) => b.key).map((b) => ({ value: b.key!, label: `${label(b.key!)} (${formatInt(b.total)})` }));

const muted = (text: string) => (
  <Box component="span" sx={{ color: tokens.muted }}>
    {text}
  </Box>
);

/** Status interno of one document: where it is on Rollup's board. */
function InternalChip({ value, doc }: { value: InternalStatus | null; doc: BoardDoc }) {
  if (!value)
    return (
      <Tooltip title="Nenhuma tarefa deste documento no quadro (o PMTS não é site de nenhum projeto, ou o projeto não tem esta etapa)">
        <Box component="span" sx={{ color: tokens.muted, fontSize: 12.5, whiteSpace: 'nowrap' }}>
          Fora do quadro
        </Box>
      </Tooltip>
    );
  return (
    <Tooltip title={INTERNAL_HELP[value]}>
      <span>
        <StatusChip label={internalLabel(value, doc)} tone={INTERNAL_TONE[value]} />
      </span>
    </Tooltip>
  );
}

/**
 * The Painel's slicers, at the top of the page: they filter everything below it (numbers, charts
 * and the PMTS list), as in the sheet.
 */
export function PmoSlicerBar({ picker }: { picker: PmtsPickerState }) {
  const selection = picker.filters.slicers;
  return (
    <Panel tour="pmo-slicers">
      <PanelHead
        title="Filtros do Painel"
        subtitle="Como as segmentações da planilha: um clique mostra só o item, Ctrl+clique soma ou tira itens, Shift+clique pega um intervalo e o funil limpa. Valem para a página inteira."
        actions={
          anySlicer(selection) ? (
            <Button variant="link" onClick={() => picker.clearSlicers()}>
              Limpar segmentações
            </Button>
          ) : undefined
        }
      />
      <PanelBody>
        {picker.slicers.isError ? (
          <ErrorBlock error={picker.slicers.error} onRetry={() => picker.slicers.refetch()} />
        ) : (
          <SlicerStrip data={picker.slicers.data} selection={selection} onChange={picker.setSlicer} />
        )}
      </PanelBody>
    </Panel>
  );
}

/**
 * The PMTS list with its filters. With a project, each PMTS shows whether it is new, changed or up
 * to date there, and the admin selects which ones to bring in (only new or changed can be selected).
 */
export function PmtsPicker({
  picker,
  projectName,
  title = 'PMTS',
  subtitle,
  projectSelect,
}: {
  picker: PmtsPickerState;
  projectName?: string;
  title?: string;
  subtitle?: string;
  /** Lets the user choose the project (Painel PMO); left out when the project is fixed. */
  projectSelect?: ReactNode;
}) {
  const { filters, set, summary, list, projectId, selected, status } = picker;
  const opts = picker.options;
  const s = summary.data;
  const [open, setOpen] = useState<PmoSite | null>(null);
  const currentMonth = todayLocal().slice(0, 7);

  const columns: Column<PmoSite>[] = [
    {
      key: 'pmts',
      header: 'PMTS',
      primary: true,
      render: (r) => <CellTitle title={`${r.pmts}${r.siteCode ? ` · ${r.siteCode}` : ''}`} sub={[r.name, [r.city, r.uf].filter(Boolean).join('/')].filter(Boolean).join(' — ')} />,
    },
    { key: 'work', header: 'Fazer?', render: (r) => <WorkMark site={r} /> },
    { key: 'kind', header: 'Tipo', render: (r) => <CellTitle title={r.kind ?? '—'} sub={r.scope.pmtsType} /> },
    {
      key: 'meta',
      header: 'Meta',
      render: (r) =>
        r.metaMonth ? (
          <Box component="strong" sx={{ color: r.metaMonth === currentMonth ? tokens.ink : undefined }}>
            {formatMonth(r.metaMonth)}
          </Box>
        ) : (
          muted('Sem meta')
        ),
    },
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
    {
      key: 'next',
      header: 'O que falta',
      render: (r) => (r.nextStep ? <StatusChip label={NEXT_STEP_LABEL[r.nextStep]} tone={NEXT_STEP_TONE[r.nextStep]} /> : muted('—')),
    },
    ...BOARD_DOCS.map(
      (doc): Column<PmoSite> => ({
        key: `internal-${doc}`,
        header: (
          <Box component="span" sx={{ display: 'flex', flexDirection: 'column', lineHeight: 1.3 }}>
            <Box component="span" sx={{ fontSize: 10.5, color: tokens.muted }}>
              Status interno
            </Box>
            {BOARD_DOC_LABEL[doc]}
          </Box>
        ),
        render: (r) => <InternalChip value={r.internal[doc]} doc={doc} />,
      }),
    ),
    { key: 'executive', header: 'Projeto executivo', render: (r) => <ExecutiveProjectMark id={r.id} pmts={r.pmts} nextStep={r.nextStep} value={r.executiveProject} /> },
    { key: 'po', header: 'PO projeto', render: (r) => <PoChip value={r.poProject} /> },
    {
      key: 'scope',
      header: 'Escopo',
      hideOnMobile: true,
      render: (r) => (
        <Box sx={{ fontSize: 12.5, lineHeight: 1.45, maxWidth: 260 }}>
          {r.scope.existingTechnologies && (
            <div>
              <Box component="span" sx={{ color: tokens.muted }}>
                Tem:{' '}
              </Box>
              {r.scope.existingTechnologies}
            </div>
          )}
          {(r.scope.technology || r.scope.frequencies) && (
            <div>
              <Box component="span" sx={{ color: tokens.muted }}>
                Instala:{' '}
              </Box>
              {[r.scope.technology, r.scope.frequencies].filter(Boolean).join(' · ')}
            </div>
          )}
        </Box>
      ),
    },
    {
      key: 'project',
      header: projectName ?? 'Projetos',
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

  return (
    <Panel>
      <PanelHead
        title={title}
        subtitle={subtitle}
        actions={
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            {picker.listFilter && (
              <Button variant="link" onClick={picker.resetList}>
                Limpar filtros
              </Button>
            )}
            <ExportButton
              disabled={!list.data?.total}
              onExport={() => exportPmts({ query: picker.exportQuery, filters, search: filters.search, status: projectId ? status : '', projectName })}
            />
          </Box>
        }
      />
      <PanelBody>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, gap: 2 }}>
          {projectSelect}
          <TextInput
            label="Buscar (vários: separe por ;)"
            placeholder="PMTS, sigla, nome ou cidade"
            value={picker.search}
            onValueChange={picker.setSearch}
            inputProps={{ maxLength: 4000 }}
          />
          <SelectInput
            label="Etapa"
            value={filters.stage}
            placeholder="Todas"
            options={[{ value: '', label: 'Todas' }, ...options(opts?.stages)]}
            onValueChange={(v) => set('stage', v)}
          />
          <SelectInput
            label="O que falta para nós"
            value={filters.nextStep}
            placeholder="Tudo"
            options={[
              { value: '', label: 'Tudo' },
              ...NEXT_STEPS.map((k) => {
                const n = opts?.nextSteps.find((b) => b.key === k)?.total ?? 0;
                return { value: k, label: `${NEXT_STEP_LABEL[k]} (${formatInt(n)})` };
              }),
              { value: 'none', label: 'Não dá para saber' },
            ]}
            onValueChange={(v) => set('nextStep', v)}
          />
          <SelectInput
            label="Fazer?"
            value={filters.work}
            placeholder="Todos"
            options={[
              { value: '', label: 'Todos' },
              { value: 'DO', label: 'Fazer' },
              { value: 'SKIP', label: 'Não fazer' },
            ]}
            onValueChange={(v) => set('work', v)}
          />
          <SelectInput
            label="Projeto executivo"
            value={filters.executiveProject}
            placeholder="Todos"
            options={[{ value: '', label: 'Todos' }, ...EXECUTIVE_STATUSES.map((s) => ({ value: s, label: EXECUTIVE_LABEL[s] }))]}
            onValueChange={(v) => set('executiveProject', v)}
          />
          {BOARD_DOCS.map((doc) => (
            <SelectInput
              key={doc}
              label={`Status interno ${BOARD_DOC_LABEL[doc]}`}
              value={filters[BOARD_FILTER[doc]]}
              placeholder="Todos"
              options={[
                { value: '', label: 'Todos' },
                ...INTERNAL_STATUSES.map((st) => ({ value: st, label: internalLabel(st, doc) })),
                { value: 'none', label: 'Fora do quadro' },
              ]}
              onValueChange={(v) => set(BOARD_FILTER[doc], v)}
            />
          ))}
          <SelectInput
            label="Tipo"
            value={filters.kind}
            placeholder="SN e AS"
            options={[
              { value: '', label: 'SN e AS' },
              { value: 'SN', label: 'SN · site novo' },
              { value: 'AS', label: 'AS · site existente' },
            ]}
            onValueChange={(v) => set('kind', v)}
          />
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
          <SelectInput
            label="Tipo de PMTS"
            value={filters.pmtsType}
            placeholder="Todos"
            options={[{ value: '', label: 'Todos' }, ...options(opts?.pmtsTypes)]}
            onValueChange={(v) => set('pmtsType', v)}
          />
          <SelectInput
            label="Onda"
            value={filters.reference}
            placeholder="Todas"
            options={[{ value: '', label: 'Todas' }, ...options(opts?.references)]}
            onValueChange={(v) => set('reference', v)}
          />
          <SelectInput
            label="Farol da etapa"
            value={filters.light}
            placeholder="Todos"
            options={[{ value: '', label: 'Todos' }, ...options(opts?.lights, (k) => k.toLowerCase())]}
            onValueChange={(v) => set('light', v)}
          />
          <SelectInput
            label="Recorte"
            value={filters.cut}
            placeholder="Painel do PMO"
            options={[
              { value: '', label: 'Painel do PMO (abas SN e AS)' },
              { value: 'all', label: 'BASE inteira' },
            ]}
            onValueChange={(v) => set('cut', v)}
          />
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
            onValueChange={picker.setShow}
          />
        </Box>
      </PanelBody>

      {projectId && s?.status && (
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', px: { xs: 2, sm: 3 }, pb: 2 }} role="group" aria-label="Situação no projeto">
          {(['', 'NEW', 'UPDATED', 'SYNCED'] as const).map((k) => {
            const active = status === k;
            const count = k ? s.status![k] : s.status!.NEW + s.status!.UPDATED + s.status!.SYNCED;
            return (
              <ButtonBase
                key={k || 'all'}
                aria-pressed={active}
                onClick={() => picker.setStatus(k)}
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
            <Button variant="link" onClick={picker.selectAll.run} disabled={picker.selectAll.isPending}>
              {picker.anyFilter || status ? 'Selecionar todos do filtro (novos e com atualização)' : 'Selecionar todos os novos e com atualização'}
            </Button>
            {selected.size > 0 && (
              <Button variant="link" onClick={() => picker.setSelected(new Set())}>
                Limpar seleção
              </Button>
            )}
            <Box sx={{ flex: 1 }} />
            <Button
              variant="cta"
              disabled={!selected.size || picker.pull.isPending}
              startIcon={picker.pull.isPending ? <CircularProgress size={14} color="inherit" /> : <ArrowDownToLine size={16} />}
              onClick={() => picker.pull.mutate()}
            >
              {selected.size ? `Trazer ${formatInt(selected.size)} para ${projectName ?? 'o projeto'}` : `Trazer para ${projectName ?? 'o projeto'}`}
            </Button>
          </>
        )}
      </Box>
      {picker.selectAll.isSuccess && picker.selectAll.data.length === 0 && (
        <Box sx={{ px: { xs: 2, sm: 3 }, pb: 1.5, fontSize: 13, color: tokens.muted }}>Nada novo nem atualizado com estes filtros: tudo em dia neste projeto.</Box>
      )}
      {picker.selectAll.isError && (
        <Box sx={{ px: { xs: 2, sm: 3 }, pb: 1.5 }}>
          <Note tone="red">{errorMessage(picker.selectAll.error)}</Note>
        </Box>
      )}
      {picker.pull.isError && (
        <Box sx={{ px: { xs: 2, sm: 3 }, pb: 1.5 }}>
          <Note tone="red">{errorMessage(picker.pull.error)}</Note>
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
            rowBackground={(r) => (r.work.decision === 'SKIP' ? SKIP_ROW_BACKGROUND : undefined)}
            onRowClick={setOpen}
            selection={projectId ? { selected, onChange: picker.setSelected, canSelect: (r) => r.status !== 'SYNCED' } : undefined}
            empty={<EmptyState title="Nenhum PMTS com estes filtros." />}
          />
          <Pager page={picker.page} pageSize={PMTS_PAGE_SIZE} total={list.data.total} onPage={picker.setPage} />
        </>
      )}

      {open && <PmtsDialog site={open} projectName={projectName} onClose={() => setOpen(null)} />}
      {picker.pulled && <PullResultDialog result={picker.pulled} projectName={projectName ?? ''} onClose={picker.closePulled} />}
    </Panel>
  );
}

export function DialogTitleBar({ id, title, sub, onClose }: { id: string; title: string; sub?: string; onClose: () => void }) {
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
    result.solutionDone && `${plural(result.solutionDone, 'site já passou do WR na planilha', 'sites já passaram do WR na planilha')}: Pré-Solução registrada como já concluída`,
    result.ppiDone && `${plural(result.ppiDone, 'site já tem a PPI validada', 'sites já têm a PPI validada')}: PPI registrada como já concluída`,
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
        Cada site trazido leva o escopo completo da planilha, que o executor vê na tarefa. Os executores são atribuídos na aba Sites do projeto, como nos outros sites (filtre pela
        meta para ver os do mês).
      </Typography>
    </Dialog>
  );
}
