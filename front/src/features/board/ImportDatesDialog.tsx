import { Box, Button } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import { useRef } from 'react';

import { refreshTasks } from '@/features/activities/queries';
import { readSpreadsheet } from '@/features/projects/workbook';
import { formatDay, plural } from '@/lib/format';
import { ApiError, errorMessage } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { FormDialog } from '@/shared/ui/FormDialog';
import { LoadingBlock } from '@/shared/ui/States';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { loadAllCards, PLAN_HEADER, readDates, savePlannedDates } from './dates';

const list = { m: 0, p: 0, listStyle: 'none', maxHeight: 280, overflowY: 'auto', border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radiusSm}px`, fontSize: 13 } as const;
const item = { display: 'flex', gap: 1.5, flexWrap: 'wrap', px: 1.5, py: 1, borderBottom: `1px solid ${tokens.lineSoft}`, '&:last-of-type': { borderBottom: 0 } } as const;

/** "Importar Excel": the board's spreadsheet with new planned dates → what changes → save. */
export function ImportDatesDialog({ projectId, stepIds, onClose }: { projectId: string; stepIds: string[]; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const read = useMutation({
    // The whole project, not the board's filters: the sheet may come from another filter.
    mutationFn: async (file: File) => {
      const sheets = await readSpreadsheet(file).catch(() => {
        throw new Error('Não foi possível ler o arquivo. Use a planilha .xlsx exportada do quadro.');
      });
      return readDates(sheets, (await loadAllCards({ projectId }, stepIds)).items);
    },
  });
  const save = useMutation({
    mutationFn: () =>
      savePlannedDates(
        projectId,
        read.data!.changes.map((c) => ({ activityId: c.card.id, plannedDate: c.to })),
      ),
    onSuccess: (n) => {
      toast(`${plural(n, 'data planejada alterada', 'datas planejadas alteradas')}.`);
      onClose();
    },
    onSettled: () => refreshTasks(qc),
  });
  const preview = read.data;
  const replanned = preview?.changes.filter((c) => c.card.replannedDate).length ?? 0;

  return (
    <FormDialog
      title="Importar datas do Excel"
      subtitle={`Exporte o quadro, altere a coluna "${PLAN_HEADER}" e envie a planilha aqui. Só essa coluna é importada.`}
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.error}
      submitLabel={preview?.changes.length ? `Alterar ${plural(preview.changes.length, 'data', 'datas')}` : 'Alterar datas'}
      submitDisabled={!preview?.changes.length || read.isPending}
      maxWidth={680}
    >
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xlsm,.csv"
        hidden
        aria-label="Planilha do quadro"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          save.reset();
          read.mutate(file);
        }}
      />
      <Button
        variant="outline"
        startIcon={<FileUp size={16} />}
        onClick={() => input.current?.click()}
        disabled={read.isPending || save.isPending}
        sx={{ alignSelf: 'flex-start' }}
      >
        {preview ? 'Escolher outra planilha' : 'Escolher planilha'}
      </Button>
      {read.isPending && <LoadingBlock label="Lendo a planilha" />}
      {read.isError && <Note tone="red">{read.error instanceof ApiError ? errorMessage(read.error) : read.error.message}</Note>}
      {preview && !read.isPending && (
        <>
          <Box sx={{ fontSize: 13.5, color: tokens.label }}>
            {preview.changes.length ? `${plural(preview.changes.length, 'data vai mudar', 'datas vão mudar')}` : 'Nenhuma data diferente das atuais'}
            {preview.unchanged > 0 && ` · ${plural(preview.unchanged, 'linha', 'linhas')} sem mudança (célula vazia mantém a data atual)`}.
          </Box>
          {preview.changes.length > 0 && (
            <Box component="ul" aria-label="Datas que vão mudar" sx={list}>
              {preview.changes.map(({ card, to }) => (
                <Box component="li" key={card.id} sx={item}>
                  <Box sx={{ flex: 1, minWidth: 180, fontWeight: 600, color: tokens.ink }}>
                    {card.site.siteCode} · {card.deliverable.name}
                  </Box>
                  <Box sx={{ fontVariantNumeric: 'tabular-nums', color: tokens.muted }}>
                    {formatDay(card.plannedDate)} → <strong>{formatDay(to)}</strong>
                  </Box>
                </Box>
              ))}
            </Box>
          )}
          {replanned > 0 && (
            <Note tone="yellow">
              {plural(replanned, 'tarefa tem', 'tarefas têm')} data replanejada, que continua valendo como prazo. Para mudar o prazo, altere a replanejada na página da tarefa.
            </Note>
          )}
          {preview.errors.length > 0 && (
            <>
              <Note tone="yellow">{plural(preview.errors.length, 'linha não será importada', 'linhas não serão importadas')}:</Note>
              <Box component="ul" aria-label="Linhas com problema" sx={list}>
                {preview.errors.map((e) => (
                  <Box component="li" key={e.line} sx={item}>
                    Linha {e.line}: {e.message}
                  </Box>
                ))}
              </Box>
            </>
          )}
        </>
      )}
    </FormDialog>
  );
}
