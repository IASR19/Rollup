import { Box, Button, CircularProgress, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Download, FileSpreadsheet, RotateCcw, Upload } from 'lucide-react';
import { type ChangeEvent, type DragEvent, useMemo, useRef, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';

import { useLookups } from '@/features/projects/queries';
import { buildRows, type CellValue, detectHeaderRow, detectTaskColumns, FIELD_LABEL, guessMapping, IMPORT_FIELDS, type ImportFieldKey, type Mapping, TASK_KIND_LABEL } from '@/features/projects/sheet';
import { downloadErrorReport, downloadTemplate, type LoadedSheet, readSpreadsheet } from '@/features/projects/workbook';
import { formatInt, formatMonth, plural } from '@/lib/format';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { Note, StatsRail, StatusChip } from '@/shared/ui/Feedback';
import { CheckLine, SelectInput, TextInput } from '@/shared/ui/Fields';
import { Panel, PanelBody, PanelHead } from '@/shared/ui/Layout';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import type { ProjectOutletContext } from './ProjectLayout';

type Step = 'file' | 'map' | 'preview' | 'done';

interface PreviewRow {
  line: number;
  clientCode: string | null;
  siteCode: string | null;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'INVALID';
  changes: string[];
  errors: { field: string; message: string }[];
}

interface Preview {
  summary: {
    total: number;
    create: number;
    update: number;
    unchanged: number;
    invalid: number;
    tasks: number;
    newTargets: string[];
  };
  rows: PreviewRow[];
}

interface CommitResult {
  summary: {
    created: number;
    updated: number;
    unchanged: number;
    skipped: number;
    tasks: number;
    newTargets: string[];
  };
  errors: PreviewRow[];
}

const ACTION_CHIP: Record<PreviewRow['action'], { label: string; tone: 'green' | 'blue' | 'neutral' | 'red' }> = {
  CREATE: { label: 'Novo', tone: 'green' },
  UPDATE: { label: 'Atualiza', tone: 'blue' },
  UNCHANGED: { label: 'Sem mudança', tone: 'neutral' },
  INVALID: { label: 'Com erro', tone: 'red' },
};

const columnName = (i: number) => {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

const STEPS: { key: Step; label: string }[] = [
  { key: 'file', label: 'Arquivo' },
  { key: 'map', label: 'Colunas' },
  { key: 'preview', label: 'Conferir' },
  { key: 'done', label: 'Pronto' },
];

function Stepper({ step }: { step: Step }) {
  const current = STEPS.findIndex((s) => s.key === step);
  return (
    <Box
      component="ol"
      aria-label="Etapas da importação"
      sx={{
        display: 'flex',
        gap: 1,
        listStyle: 'none',
        p: 0,
        m: 0,
        mb: 2.5,
        flexWrap: 'wrap',
      }}
    >
      {STEPS.map((s, i) => (
        <Box
          component="li"
          key={s.key}
          aria-current={i === current ? 'step' : undefined}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            fontSize: 13,
            fontWeight: 600,
            color: i <= current ? tokens.ink : tokens.subtle,
          }}
        >
          <Box
            sx={{
              width: 8,
              height: 18,
              transform: 'skewX(-14deg)',
              borderRadius: '2px',
              background: i < current ? tokens.primary : i === current ? tokens.accent : tokens.line,
            }}
          />
          {String(i + 1).padStart(2, '0')} {s.label}
          {i < STEPS.length - 1 && (
            <Box component="span" sx={{ color: tokens.line, mx: 0.5 }}>
              /
            </Box>
          )}
        </Box>
      ))}
    </Box>
  );
}

export default function ImportTab() {
  const { project } = useOutletContext<ProjectOutletContext>();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('file');
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<LoadedSheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState(0);
  const [mapping, setMapping] = useState<Mapping>({});
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'ALL' | PreviewRow['action']>('ALL');
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [dragging, setDragging] = useState(false);

  const lookups = useLookups();
  const executors = useMemo(() => (lookups.data?.partners ?? []).filter((p) => p.active).map((p) => p.name), [lookups.data]);
  const matrix: CellValue[][] = useMemo(() => sheets[sheetIndex]?.matrix ?? [], [sheets, sheetIndex]);
  const headers = useMemo(() => matrix[headerRow] ?? [], [matrix, headerRow]);
  const taskColumns = useMemo(() => detectTaskColumns(headers, project.pipeline), [headers, project.pipeline]);
  const rows = useMemo(() => buildRows(matrix, headerRow, mapping, 1, taskColumns), [matrix, headerRow, mapping, taskColumns]);
  // Task columns ("PPI · Executor"…) are never offered as site fields.
  const guess = (h: CellValue[]) => guessMapping(h, new Set(detectTaskColumns(h, project.pipeline).map((c) => c.col)));
  const template = () => void downloadTemplate({ name: project.name, pipeline: project.pipeline, executors });
  const taskSummary = [...new Set(taskColumns.map((c) => c.stepId))].map((id) => {
    const cols = taskColumns.filter((c) => c.stepId === id);
    return `${cols[0].stepName} (${cols.map((c) => TASK_KIND_LABEL[c.kind].toLowerCase()).join(', ')})`;
  });

  const validate = useMutation({
    mutationFn: () =>
      api.post<Preview>('/sites/import/validate', {
        projectId: project.id,
        rows,
      }),
    onSuccess: (res) => {
      setFilter(res.summary.invalid ? 'INVALID' : 'ALL');
      setSkipInvalid(false);
      setStep('preview');
    },
  });
  const commit = useMutation({
    mutationFn: () =>
      api.post<CommitResult>('/sites/import/commit', {
        projectId: project.id,
        rows,
        skipInvalid,
      }),
    onSuccess: async (res) => {
      setStep('done');
      await qc.invalidateQueries({ queryKey: ['sites', project.id] });
      await qc.invalidateQueries({ queryKey: ['projects'] });
      await qc.invalidateQueries({ queryKey: ['lookups'] });
      toast(`Importação concluída: ${plural(res.summary.created, 'site novo', 'sites novos')} e ${plural(res.summary.updated, 'atualizado', 'atualizados')}.`);
    },
  });

  const load = async (file: File) => {
    setReadError(null);
    if (!/\.(xlsx|xlsm|csv|txt)$/i.test(file.name)) {
      setReadError('Use uma planilha .xlsx, .xlsm ou .csv. Arquivos .xls antigos precisam ser salvos como .xlsx antes.');
      return;
    }
    setReading(true);
    try {
      const loaded = (await readSpreadsheet(file)).filter((s) => s.matrix.length > 0);
      if (!loaded.length) throw new Error('empty');
      setFileName(file.name);
      setSheets(loaded);
      setSheetIndex(0);
      const header = detectHeaderRow(loaded[0].matrix);
      setHeaderRow(header);
      setMapping(guess(loaded[0].matrix[header] ?? []));
      setStep('map');
    } catch {
      setReadError('Não foi possível ler a planilha. Confira se o arquivo abre no Excel e tem dados na primeira aba.');
    } finally {
      setReading(false);
    }
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void load(file);
    e.target.value = '';
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void load(file);
  };

  const changeSheet = (i: number) => {
    setSheetIndex(i);
    const header = detectHeaderRow(sheets[i].matrix);
    setHeaderRow(header);
    setMapping(guess(sheets[i].matrix[header] ?? []));
  };
  const changeHeader = (line: number) => {
    const idx = Math.min(Math.max(0, line - 1), Math.max(0, matrix.length - 1));
    setHeaderRow(idx);
    setMapping(guess(matrix[idx] ?? []));
  };

  const reset = () => {
    setStep('file');
    setSheets([]);
    setMapping({});
    validate.reset();
    commit.reset();
  };

  const preview = validate.data;
  const shownRows = (preview?.rows ?? []).filter((r) => filter === 'ALL' || r.action === filter).slice(0, 500);
  const invalidRows = (preview?.rows ?? []).filter((r) => r.action === 'INVALID');
  const columnOptions = [
    { value: '', label: 'Não importar' },
    ...headers.map((h, i) => ({
      value: String(i),
      label: `${columnName(i)} · ${h ?? '(sem título)'}`,
    })),
  ];
  const firstData = matrix[headerRow + 1] ?? [];
  const tooMany = rows.length > 5000;

  return (
    <>
      <Stepper step={step} />

      {step === 'file' && (
        <Panel>
          <PanelHead
            title="Importar planilha"
            subtitle="Cada linha é um site com as tarefas dele (executor, situação e data de cada etapa). A chave é o código do cliente: reimportar a mesma planilha atualiza, nunca duplica."
            actions={
              <Button variant="cta" startIcon={<Download />} onClick={template}>
                Baixar modelo
              </Button>
            }
          />
          <PanelBody>
            <Box
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              sx={{
                border: `1.5px dashed ${dragging ? tokens.primary : tokens.inputBorder}`,
                background: dragging ? tokens.highlight : tokens.soft,
                borderRadius: '8px',
                p: { xs: 3, sm: 5 },
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 1.5,
                textAlign: 'center',
              }}
            >
              <Box sx={{ fontSize: 13, color: tokens.muted, maxWidth: 560, mb: 1 }}>
                1. Baixe o modelo deste projeto (já vem com as etapas {project.pipeline.map((p) => p.name).join(', ')} e a lista de executores). 2. Preencha. 3. Importe aqui.
              </Box>
              <FileSpreadsheet size={34} strokeWidth={1.6} style={{ color: tokens.primary }} />
              <Box sx={{ fontWeight: 700, color: tokens.ink }}>Arraste a planilha aqui</Box>
              <Box sx={{ fontSize: 13, color: tokens.muted }}>.xlsx, .xlsm ou .csv · até 5.000 linhas por vez · o arquivo é lido no seu navegador</Box>
              <input ref={input} type="file" hidden accept=".xlsx,.xlsm,.csv,.txt" onChange={onPick} />
              <Button variant="cta" startIcon={reading ? <CircularProgress size={14} color="inherit" /> : <Upload />} onClick={() => input.current?.click()} disabled={reading}>
                {reading ? 'Lendo planilha' : 'Escolher arquivo'}
              </Button>
            </Box>
            {readError && (
              <Note tone="red" sx={{ mt: 2 }}>
                {readError}
              </Note>
            )}
          </PanelBody>
        </Panel>
      )}

      {step === 'map' && (
        <Panel>
          <PanelHead title="Ligue as colunas da planilha aos campos da Rollup" subtitle={`${fileName} · ${plural(rows.length, 'linha com dados', 'linhas com dados')}`} />
          <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 200px' },
                gap: 2,
              }}
            >
              {sheets.length > 1 ? (
                <SelectInput
                  label="Aba"
                  value={String(sheetIndex)}
                  options={sheets.map((s, i) => ({
                    value: String(i),
                    label: s.name,
                  }))}
                  onValueChange={(v) => changeSheet(Number(v))}
                />
              ) : (
                <span />
              )}
              <TextInput label="Linha do cabeçalho" type="number" value={String(headerRow + 1)} onValueChange={(v) => changeHeader(Number(v) || 1)} inputProps={{ min: 1 }} />
            </Box>
            <Box
              sx={{
                border: `1px solid ${tokens.line}`,
                borderRadius: '6px',
                overflow: 'hidden',
              }}
            >
              {IMPORT_FIELDS.map((f) => {
                const col = mapping[f.key];
                const sample = col === undefined ? null : firstData[col];
                return (
                  <Box
                    key={f.key}
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: { xs: '1fr', sm: '220px 1fr 1fr' },
                      gap: { xs: 1, sm: 2 },
                      alignItems: 'center',
                      px: 2,
                      py: 1.25,
                      borderBottom: `1px solid ${tokens.lineSoft}`,
                      '&:last-of-type': { borderBottom: 0 },
                    }}
                  >
                    <Box
                      sx={{
                        fontWeight: 600,
                        fontSize: 13.5,
                        color: tokens.ink,
                      }}
                    >
                      {f.label}
                      {'required' in f && f.required && (
                        <Box component="span" sx={{ color: tokens.muted, fontWeight: 400 }}>
                          {' '}
                          · obrigatório
                        </Box>
                      )}
                    </Box>
                    <SelectInput
                      label={
                        <Box
                          component="span"
                          sx={{
                            position: 'absolute',
                            width: '1px',
                            height: '1px',
                            overflow: 'hidden',
                            clip: 'rect(0 0 0 0)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Coluna para {f.label}
                        </Box>
                      }
                      value={col === undefined ? '' : String(col)}
                      options={columnOptions}
                      onValueChange={(v) =>
                        setMapping((m) => {
                          const next = { ...m };
                          if (v === '') delete next[f.key as ImportFieldKey];
                          else next[f.key as ImportFieldKey] = Number(v);
                          return next;
                        })
                      }
                    />
                    <Box
                      sx={{
                        fontSize: 12.5,
                        color: tokens.muted,
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {sample === null || sample === undefined ? '—' : `ex.: ${String(sample)}`}
                    </Box>
                  </Box>
                );
              })}
            </Box>
            {taskColumns.length ? (
              <Note tone="green">Colunas de tarefas reconhecidas: {taskSummary.join('; ')}.</Note>
            ) : (
              <Note>
                Nenhuma coluna de tarefa nesta planilha: os sites entram com as tarefas sem executor. Para atribuir executores e marcar etapas na importação, use o{' '}
                <Box component="button" type="button" onClick={template} sx={{ border: 0, p: 0, background: 'none', color: tokens.primary, font: 'inherit', cursor: 'pointer', textDecoration: 'underline' }}>
                  modelo deste projeto
                </Box>
                .
              </Note>
            )}
            {mapping.clientCode === undefined && <Note tone="yellow">Escolha a coluna do código do cliente: ela é a chave da importação.</Note>}
            {tooMany && <Note tone="red">A planilha tem {formatInt(rows.length)} linhas. Divida em arquivos de até 5.000 linhas.</Note>}
            {validate.isError && <Note tone="red">{errorMessage(validate.error)}</Note>}
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 1.25,
                flexWrap: 'wrap',
              }}
            >
              <Button variant="outline" startIcon={<ArrowLeft />} onClick={reset}>
                Outro arquivo
              </Button>
              <Button
                variant="cta"
                endIcon={validate.isPending ? <CircularProgress size={14} color="inherit" /> : <ArrowRight />}
                disabled={mapping.clientCode === undefined || !rows.length || tooMany || validate.isPending}
                onClick={() => validate.mutate()}
              >
                {validate.isPending ? 'Conferindo' : `Conferir ${plural(rows.length, 'linha', 'linhas')}`}
              </Button>
            </Box>
          </PanelBody>
        </Panel>
      )}

      {step === 'preview' && preview && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <StatsRail
            items={[
              {
                label: 'Sites novos',
                value: formatInt(preview.summary.create),
              },
              {
                label: 'Atualizações',
                value: formatInt(preview.summary.update),
              },
              {
                label: 'Tarefas alteradas',
                value: formatInt(preview.summary.tasks),
              },
              {
                label: 'Sem mudança',
                value: formatInt(preview.summary.unchanged),
              },
              {
                label: 'Linhas com erro',
                value: formatInt(preview.summary.invalid),
                color: preview.summary.invalid ? tokens.danger : undefined,
              },
            ]}
          />
          {preview.summary.newTargets.length > 0 && (
            <Note>
              Metas que serão criadas no projeto: <strong>{preview.summary.newTargets.map((m) => formatMonth(m)).join(', ')}</strong>.
            </Note>
          )}
          <Panel>
            <PanelHead
              title="Prévia"
              subtitle={shownRows.length === 500 ? 'Mostrando as primeiras 500 linhas deste filtro.' : undefined}
              actions={
                invalidRows.length > 0 && (
                  <Button
                    variant="outline"
                    startIcon={<Download />}
                    onClick={() => void downloadErrorReport(invalidRows, `erros-importacao-${fileName.replace(/\.[^.]+$/, '')}.xlsx`)}
                  >
                    Baixar relatório de erros
                  </Button>
                )
              }
            />
            <Box
              sx={{
                display: 'flex',
                gap: 1,
                px: 2.5,
                pb: 1.5,
                flexWrap: 'wrap',
              }}
            >
              {(['ALL', 'INVALID', 'CREATE', 'UPDATE', 'UNCHANGED'] as const).map((f) => (
                <Button key={f} size="small" variant={filter === f ? 'contained' : 'outline'} onClick={() => setFilter(f)}>
                  {f === 'ALL' ? 'Todas' : ACTION_CHIP[f].label}
                </Button>
              ))}
            </Box>
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label="Prévia da importação">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ width: 70 }}>Linha</TableCell>
                    <TableCell>Código</TableCell>
                    <TableCell>Sigla</TableCell>
                    <TableCell>Resultado</TableCell>
                    <TableCell>Detalhe</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shownRows.map((r) => (
                    <TableRow key={r.line}>
                      <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.line}</TableCell>
                      <TableCell>{r.clientCode ?? '—'}</TableCell>
                      <TableCell>{r.siteCode ?? '—'}</TableCell>
                      <TableCell>
                        <StatusChip label={ACTION_CHIP[r.action].label} tone={ACTION_CHIP[r.action].tone} />
                      </TableCell>
                      <TableCell sx={{ fontSize: 13 }}>
                        {r.errors.length
                          ? r.errors.map((e, i) => (
                              <Box key={i} sx={{ color: tokens.danger }}>
                                <strong>{FIELD_LABEL[e.field] ?? 'Linha'}:</strong> {e.message}
                              </Box>
                            ))
                          : r.changes.length
                            ? `Muda: ${r.changes.map((c) => FIELD_LABEL[c] ?? c).join(', ')}`
                            : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </Panel>
          {preview.summary.invalid > 0 && (
            <CheckLine checked={skipInvalid} onChange={setSkipInvalid}>
              Importar só as linhas válidas e deixar as {formatInt(preview.summary.invalid)} com erro de fora (elas ficam no relatório de erros)
            </CheckLine>
          )}
          {commit.isError && (
            <Note tone="red">
              {commit.error instanceof ApiError && commit.error.errorCode === 'IMPORT_INVALID'
                ? 'A planilha mudou de situação desde a conferência. Confira de novo.'
                : errorMessage(commit.error)}
            </Note>
          )}
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 1.25,
              flexWrap: 'wrap',
            }}
          >
            <Button variant="outline" startIcon={<ArrowLeft />} onClick={() => setStep('map')}>
              Voltar às colunas
            </Button>
            <Button
              variant="cta"
              disabled={commit.isPending || (preview.summary.invalid > 0 && !skipInvalid) || preview.summary.create + preview.summary.update === 0}
              onClick={() => commit.mutate()}
              startIcon={commit.isPending ? <CircularProgress size={14} color="inherit" /> : undefined}
            >
              {commit.isPending
                ? 'Importando'
                : preview.summary.create + preview.summary.update === 0
                  ? 'Nada para importar'
                  : `Importar ${plural(preview.summary.create + preview.summary.update, 'site', 'sites')}`}
            </Button>
          </Box>
        </Box>
      )}

      {step === 'done' && commit.data && (
        <Panel>
          <PanelHead title="Importação concluída" subtitle={fileName} />
          <PanelBody sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <StatsRail
              items={[
                {
                  label: 'Sites novos',
                  value: formatInt(commit.data.summary.created),
                },
                {
                  label: 'Atualizados',
                  value: formatInt(commit.data.summary.updated),
                },
                {
                  label: 'Tarefas alteradas',
                  value: formatInt(commit.data.summary.tasks),
                },
                {
                  label: 'Sem mudança',
                  value: formatInt(commit.data.summary.unchanged),
                },
                {
                  label: 'Deixados de fora',
                  value: formatInt(commit.data.summary.skipped),
                },
              ]}
            />
            <Note tone="green">
              Os sites novos já têm uma tarefa por etapa do pipeline. As que vieram com executor na planilha já foram atribuídas e o executor foi avisado; as demais ficam sem executor para atribuir
              depois (Quadro ou lista de sites). Próximo passo: anexar o pacote de entrada de cada site (o primeiro anexo já o deixa pronto).
            </Note>
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
              <Button variant="cta" onClick={() => navigate(`/admin/projetos/${project.id}`)}>
                Ver sites do projeto
              </Button>
              {commit.data.errors.length > 0 && (
                <Button
                  variant="outline"
                  startIcon={<Download />}
                  onClick={() => void downloadErrorReport(commit.data.errors, `erros-importacao-${fileName.replace(/\.[^.]+$/, '')}.xlsx`)}
                >
                  Relatório das linhas de fora
                </Button>
              )}
              <Button variant="outline" startIcon={<RotateCcw />} onClick={reset}>
                Importar outra planilha
              </Button>
            </Box>
          </PanelBody>
        </Panel>
      )}
    </>
  );
}
