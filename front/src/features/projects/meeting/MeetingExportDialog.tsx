import { Box, Button, CircularProgress, Dialog } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, Images } from 'lucide-react';
import { type ComponentType, useMemo, useRef, useState } from 'react';

import { DialogTitleBar } from '@/features/pmo/PmtsPicker';
import { formatDayWeek, formatMonth } from '@/lib/format';
import { api, errorMessage } from '@/shared/api/client';
import { CheckLine, SelectInput } from '@/shared/ui/Fields';
import { Note } from '@/shared/ui/Feedback';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import type { ProjectDetail } from '../types';
import { downloadBlob } from '@/shared/export/files';
import { buildWorkbook, fileBase, type SectionKey, sheetHasRows, totalLabel } from './excel';
import { type CardHeader, DueBody, ExportCard, HandsBody, PmoBody, StepsBody, SummaryBody, WeeksBody } from './MeetingCards';
import { buildReport, type MeetingData, type MeetingFilters, type MeetingReport } from './report';

type ImageKey = Exclude<SectionKey, 'sites'>;

interface Section {
  key: SectionKey;
  label: string;
  caption?: string;
  /** Drawn as an image; without it the section exists only in the spreadsheet. */
  Body?: ComponentType<{ r: MeetingReport }>;
}
type ImageSection = Section & { key: ImageKey; Body: ComponentType<{ r: MeetingReport }> };

const SECTIONS: Section[] = [
  { key: 'summary', label: 'Resumo', Body: SummaryBody },
  { key: 'steps', label: 'Andamento por documento', caption: 'Onde cada documento do pipeline está agora.', Body: StepsBody },
  { key: 'weeks', label: 'Evolução semanal', caption: 'Documentos entregues pelo executor e aprovados pelo cliente, por semana do ano.', Body: WeeksBody },
  {
    key: 'due',
    label: 'Prazos por semana',
    caption: 'Documentos com a gente que ainda correm contra o prazo (a fazer, em execução ou em revisão interna), pela semana do prazo.',
    Body: DueBody,
  },
  { key: 'hands', label: 'Nas nossas mãos', caption: 'O que depende da nossa equipe, do mais urgente ao menos urgente. Sem nomes: só se há alguém executando.', Body: HandsBody },
  { key: 'pmo', label: 'O que falta (Painel PMO)', caption: 'Próximo passo de cada site segundo a última planilha do PMO.', Body: PmoBody },
  { key: 'sites', label: 'Lista de sites (só na planilha)' },
];

type Busy = 'images' | 'excel' | `card:${ImageKey}` | null;

async function renderPng(node: HTMLElement): Promise<Blob> {
  const { toBlob } = await import('html-to-image');
  const blob = await toBlob(node, {
    pixelRatio: 2,
    backgroundColor: '#FFFFFF',
    filter: (n) => !(n instanceof HTMLElement && n.dataset.noExport !== undefined),
  });
  if (!blob) throw new Error('Não foi possível gerar a imagem.');
  return blob;
}

/** "Exportar para reunião": charts to paste in an e-mail and a spreadsheet with everything, per project. */
export default function MeetingExportDialog({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const toast = useToast();
  const data = useQuery({
    queryKey: ['projects', project.id, 'meeting-report'],
    queryFn: () => api.get<MeetingData>(`/projects/${project.id}/meeting-report`),
    staleTime: 0,
  });
  const [filters, setFilters] = useState<MeetingFilters>({ targetId: '', stepId: '' });
  const [chosen, setChosen] = useState<Set<SectionKey>>(() => new Set(SECTIONS.map((s) => s.key)));
  const [busy, setBusy] = useState<Busy>(null);
  const cards = useRef<Partial<Record<ImageKey, HTMLDivElement | null>>>({});

  const report = useMemo(() => (data.data ? buildReport(data.data, project.pipeline, project.targets, filters) : null), [data.data, project.pipeline, project.targets, filters]);

  const goalOptions = [
    { value: '', label: 'Todas as metas' },
    ...project.targets.map((t) => ({ value: t.id, label: `Meta ${formatMonth(t.month)}` })),
    { value: 'none', label: 'Sites sem meta' },
  ];
  const stepOptions = [{ value: '', label: 'Todos os documentos' }, ...project.pipeline.map((p) => ({ value: p.id, label: p.name }))];
  const filterLabel = [goalOptions.find((o) => o.value === filters.targetId)?.label ?? '', stepOptions.find((o) => o.value === filters.stepId)?.label ?? ''].join(' · ');

  const available = (key: SectionKey) => Boolean(report) && (key !== 'pmo' || report!.pmo.length > 0);
  const selected = SECTIONS.filter((s) => chosen.has(s.key) && available(s.key));
  const imageSections = selected.filter((s): s is ImageSection => Boolean(s.Body));

  const toggle = (key: SectionKey, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const run = async (kind: Busy, job: () => Promise<void>) => {
    setBusy(kind);
    try {
      await job();
    } catch (e) {
      toast(e instanceof Error && !('errorCode' in e) ? e.message : errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (!report) {
    return (
      <Dialog open onClose={onClose} PaperProps={{ sx: { maxWidth: 560, width: '100%', p: 3.5 } }} aria-labelledby="meeting-title">
        <DialogTitleBar id="meeting-title" title="Exportar para reunião" onClose={onClose} />
        {data.isError ? <ErrorBlock error={data.error} onRetry={() => data.refetch()} /> : <LoadingBlock label="Montando o relatório" />}
      </Dialog>
    );
  }

  const base = fileBase(project.name, report);
  const header: CardHeader = { project: `${project.name} · ${project.clientName}`, generated: `Gerado em ${formatDayWeek(report.today)}`, filters: filterLabel };
  const nodeOf = (key: ImageKey) => {
    const node = cards.current[key];
    if (!node) throw new Error('A seção ainda não está na tela.');
    return node;
  };

  const downloadImages = () =>
    run('images', async () => {
      const files = [];
      for (const s of imageSections) files.push({ name: `${base}-${s.key}.png`, input: await renderPng(nodeOf(s.key)), lastModified: new Date() });
      const { downloadZip } = await import('client-zip');
      downloadBlob(await downloadZip(files).blob(), `${base}-imagens.zip`);
    });

  const downloadExcel = () =>
    run('excel', async () => {
      const keys = selected.map((s) => s.key).filter((k) => sheetHasRows(k, report));
      downloadBlob(await buildWorkbook(report, keys, { projectName: project.name, clientName: project.clientName, filterLabel }), `${base}.xlsx`);
    });

  const copyCard = (key: ImageKey) =>
    run(`card:${key}`, async () => {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('Este navegador não deixa copiar imagens. Use o botão de baixar.');
      // The promise goes straight into ClipboardItem so the browser keeps the click as the user gesture.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': renderPng(nodeOf(key)) })]);
      toast('Imagem copiada. É só colar no e-mail.');
    });

  const downloadCard = (key: ImageKey) => run(`card:${key}`, async () => downloadBlob(await renderPng(nodeOf(key)), `${base}-${key}.png`));

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth={false} PaperProps={{ sx: { maxWidth: 1240, width: '100%', p: { xs: 2, sm: 3.5 } } }} aria-labelledby="meeting-title">
      <DialogTitleBar
        id="meeting-title"
        title="Exportar para reunião"
        sub={`${totalLabel(report)} · ${formatDayWeek(report.today)}. As imagens servem para colar no e-mail ou na apresentação; a planilha leva tudo, com datas e semana do ano.`}
        onClose={onClose}
      />

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '220px 220px 1fr' }, gap: 2, alignItems: 'start' }}>
        <SelectInput label="Meta" value={filters.targetId} options={goalOptions} onValueChange={(v) => setFilters((f) => ({ ...f, targetId: v }))} />
        <SelectInput label="Documento" value={filters.stepId} options={stepOptions} onValueChange={(v) => setFilters((f) => ({ ...f, stepId: v }))} />
        <Box>
          <Box sx={{ fontSize: 13, fontWeight: 600, color: tokens.label, mb: 1 }}>O que vai no material</Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2.5, rowGap: 1 }}>
            {SECTIONS.map((s) => (
              <Box key={s.key} sx={{ opacity: available(s.key) ? 1 : 0.5 }}>
                <CheckLine checked={chosen.has(s.key) && available(s.key)} onChange={(v) => available(s.key) && toggle(s.key, v)}>
                  {s.label}
                </CheckLine>
              </Box>
            ))}
          </Box>
        </Box>
      </Box>

      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'center', mt: 2.5, pb: 2.5, borderBottom: `1px solid ${tokens.line}` }}>
        <Button
          variant="contained"
          onClick={downloadImages}
          disabled={Boolean(busy) || !imageSections.length}
          startIcon={busy === 'images' ? <CircularProgress size={16} /> : <Images size={17} />}
        >
          Baixar imagens (.zip)
        </Button>
        <Button
          variant="outlined"
          onClick={downloadExcel}
          disabled={Boolean(busy) || !selected.length}
          startIcon={busy === 'excel' ? <CircularProgress size={16} /> : <FileSpreadsheet size={17} />}
        >
          Baixar planilha (.xlsx)
        </Button>
        <Box sx={{ fontSize: 12.5, color: tokens.muted }}>Nada é enviado pelo sistema: anexe os arquivos no seu e-mail.</Box>
      </Box>

      {!report.total && (
        <Note tone="yellow" sx={{ mt: 2.5 }}>
          Nenhum documento com esses filtros.
        </Note>
      )}

      <Box sx={{ display: 'grid', gap: 2.5, mt: 2.5 }}>
        {imageSections.map(({ key, label, caption, Body }) => (
          // Charts keep a fixed minimum width (the image looks the same on any screen); narrow screens scroll sideways.
          <Box key={key} sx={{ overflowX: 'auto' }}>
            <Box sx={{ minWidth: 900 }}>
              <ExportCard
                ref={(node) => {
                  cards.current[key] = node;
                }}
                title={label}
                caption={caption}
                header={header}
                busy={Boolean(busy)}
                onCopy={() => copyCard(key)}
                onDownload={() => downloadCard(key)}
              >
                <Body r={report} />
              </ExportCard>
            </Box>
          </Box>
        ))}
      </Box>
    </Dialog>
  );
}
