import { Box, Button, IconButton, Tooltip } from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useState } from 'react';

import { formatDateTime, plural } from '@/lib/format';
import { download } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Note } from '@/shared/ui/Feedback';
import { CheckLine, SelectInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { Between } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { type ClientReportMade, useClientReportOverview, useClientReportPreview, useMarkReported, useUndoReport } from './api';

const NEW = 'NEW';

const nameOf = (r: ClientReportMade) => (r.initial ? 'Enviadas até 27/12/2026' : formatDateTime(r.reportedAt));

/**
 * "Reporte diário" to the client: the tasks with the client that were not reported yet, whatever the
 * day they were sent (decision I136). Opening the draft marks them as reported, so the next report
 * brings only what is new; a report can be downloaded again or undone. Recipients, text and columns
 * come from the project's report template in Controle de e-mail (decision I115).
 */
export function ClientReportDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  /** The new report, or one already made (kept whole: just made, it is not in the list yet). */
  const [made, setMade] = useState<ClientReportMade | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const overview = useClientReportOverview(projectId);
  const pending = overview.data?.pending ?? [];
  const reports = overview.data?.reports ?? [];
  const ids = pending.filter((t) => !left.has(t.id)).map((t) => t.id);
  const isNew = !made;
  const preview = useClientReportPreview(projectId, isNew ? ids : []);
  const mark = useMarkReported(projectId);
  const undo = useUndoReport(projectId);
  const eml = useMutation({ mutationFn: (reportId: string) => download('/email-signal/client-report/eml', { projectId, reportId }) });
  const busy = mark.isPending || undo.isPending || eml.isPending;
  const p = preview.data;
  // What is marked is what the preview shows: not while it still shows the previous list.
  const ready = ids.length > 0 && Boolean(p) && !preview.isPlaceholderData && !preview.isError;

  const change = (next: string) => {
    mark.reset();
    undo.reset();
    eml.reset();
    setMade(reports.find((r) => r.id === next) ?? null);
  };
  /** Marked first: if the download fails, the report is there to be downloaded again. */
  const report = (withDraft: boolean) =>
    mark.mutate(ids, {
      onSuccess: (report) => {
        setLeft(new Set());
        setMade({ ...report, initial: false });
        if (withDraft) eml.mutate(report.id);
      },
    });
  const toggle = (id: string, on: boolean) => {
    const next = new Set(left);
    if (on) next.delete(id);
    else next.add(id);
    setLeft(next);
  };

  return (
    <FormDialog
      title="Reporte diário ao cliente"
      subtitle={overview.data ? `${plural(pending.length, 'atividade ainda não reportada', 'atividades ainda não reportadas')}` : undefined}
      onClose={onClose}
      onSubmit={() => (made ? eml.mutate(made.id) : report(true))}
      busy={busy}
      busyLabel="Gerando"
      submitLabel={isNew ? 'Abrir no Outlook' : 'Baixar de novo'}
      submitDisabled={made ? made.initial : !ready}
      error={mark.error ?? eml.error}
      cancelLabel="Fechar"
      maxWidth={860}
    >
      {overview.isLoading ? (
        <LoadingBlock />
      ) : overview.isError ? (
        <ErrorBlock error={overview.error} onRetry={() => void overview.refetch()} />
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box sx={{ maxWidth: 380 }}>
            <SelectInput
              label="Reporte"
              value={made?.id ?? NEW}
              onValueChange={change}
              options={[
                { value: NEW, label: `Novo: ainda não reportadas (${pending.length})` },
                ...(made && !reports.some((r) => r.id === made.id) ? [made, ...reports] : reports).map((r) => ({ value: r.id, label: `${nameOf(r)} · ${plural(r.count, 'atividade', 'atividades')}` })),
              ]}
            />
          </Box>
          {made ? (
            <>
              <Note tone="info">
                {made.initial
                  ? 'Enviadas ao cliente até 27/12/2026, antes de o Rollup guardar os reportes: contam como já reportadas e não têm rascunho para baixar.'
                  : `Reportadas em ${formatDateTime(made.reportedAt)}: estes envios não entram nos próximos reportes. O rascunho baixado de novo é o mesmo que foi gerado.`}
              </Note>
              <Box>
                <Button variant="outline" disabled={busy} onClick={() => setUndoing(true)}>
                  Desfazer este reporte
                </Button>
              </Box>
              <ConfirmDialog
                open={undoing}
                title="Desfazer este reporte?"
                confirmLabel="Desfazer"
                danger
                busy={undo.isPending}
                error={undo.error}
                onClose={() => {
                  undo.reset();
                  setUndoing(false);
                }}
                onConfirm={() =>
                  undo.mutate(made.id, {
                    onSuccess: () => {
                      setUndoing(false);
                      setMade(null);
                    },
                  })
                }
              >
                {nameOf(made)}: {plural(made.count, 'atividade', 'atividades')}. As que ainda estão em Enviado ao cliente voltam para a lista das não reportadas, e o rascunho deste reporte é apagado.
              </ConfirmDialog>
            </>
          ) : pending.length === 0 ? (
            <Note tone="info">Tudo o que está em Enviado ao cliente já foi reportado.</Note>
          ) : (
            <>
              <Box
                role="group"
                aria-label="Atividades do reporte"
                sx={{ display: 'flex', flexDirection: 'column', gap: 1, maxHeight: 200, overflowY: 'auto', border: `1px solid ${tokens.line}`, borderRadius: '6px', p: 1.5 }}
              >
                {pending.map((t) => (
                  <CheckLine key={t.id} checked={!left.has(t.id)} onChange={(on) => toggle(t.id, on)}>
                    {t.siteCode} · {t.activity} · enviada em {formatDateTime(t.sentAt)}
                  </CheckLine>
                ))}
              </Box>
              {ids.length === 0 ? (
                <Note tone="info">Marque ao menos uma atividade.</Note>
              ) : preview.isError ? (
                <ErrorBlock error={preview.error} onRetry={() => void preview.refetch()} />
              ) : !p ? (
                <LoadingBlock />
              ) : (
                <>
                  <Between label="Para" value={p.to.join('; ') || '— (sem destinatários: ajuste em Controle de e-mail ou preencha no Outlook)'} />
                  <Between label="Cc" value={p.cc.join('; ') || '— (sem cópia: ajuste em Controle de e-mail)'} />
                  <Between label="Assunto" value={p.subject} />
                  <Box
                    component="iframe"
                    title="Prévia do reporte"
                    // No scripts, no navigation: only the rendered body (already escaped by the API).
                    sandbox=""
                    srcDoc={p.html}
                    sx={{ width: '100%', height: 320, border: `1px solid ${tokens.line}`, borderRadius: '6px', background: '#fff' }}
                  />
                  <Note tone="info">
                    Ao abrir no Outlook, as atividades marcadas ficam como reportadas e não entram no próximo reporte; as desmarcadas continuam na lista. O botão baixa um rascunho (.eml): confira no Outlook e envie.
                  </Note>
                </>
              )}
              <Box>
                <Button variant="outline" disabled={busy || !ready} onClick={() => report(false)}>
                  Já reportei: só marcar, sem e-mail
                </Button>
              </Box>
            </>
          )}
        </Box>
      )}
    </FormDialog>
  );
}

/** The button on top of the "Enviado ao cliente" column (icon only: the header is narrow). */
export function ClientReportButton({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip title="Gerar reporte diário ao cliente">
        <IconButton
          aria-label="Gerar reporte diário ao cliente"
          size="small"
          onClick={() => setOpen(true)}
          sx={{ color: tokens.muted, p: 0.5, '&:hover': { color: tokens.primary } }}
        >
          <FileText size={16} />
        </IconButton>
      </Tooltip>
      {open && <ClientReportDialog projectId={projectId} onClose={() => setOpen(false)} />}
    </>
  );
}
