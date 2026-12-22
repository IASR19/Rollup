import { Box, IconButton, Tooltip } from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useState } from 'react';

import { formatDay, todayLocal } from '@/lib/format';
import { download } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { Between } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { useClientReport } from './api';

/**
 * "Reporte diário" to the client: the documents sent to the client on one day (today by default),
 * as an Outlook draft. Earlier days stay out, so documents still waiting for the client's answer
 * are not reported again (decision I114). Recipients, text and columns come from the project's
 * report template in Controle de e-mail (decision I115).
 */
export function ClientReportDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const [date, setDate] = useState(todayLocal());
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const preview = useClientReport(projectId, date, valid);
  const eml = useMutation({ mutationFn: () => download('/email-signal/client-report/eml', { projectId, date }) });
  const p = preview.data;

  return (
    <FormDialog
      title="Reporte diário ao cliente"
      subtitle={p ? (p.count === 1 ? '1 atividade enviada nesse dia' : `${p.count} atividades enviadas nesse dia`) : undefined}
      onClose={onClose}
      onSubmit={() => eml.mutate()}
      busy={eml.isPending}
      busyLabel="Gerando"
      submitLabel="Abrir no Outlook"
      submitDisabled={!p?.count}
      error={eml.error}
      cancelLabel="Fechar"
      maxWidth={860}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ maxWidth: 220 }}>
          <TextInput label="Enviados ao cliente em" type="date" value={date} onValueChange={setDate} />
        </Box>
        {!valid ? null : preview.isLoading ? (
          <LoadingBlock />
        ) : preview.isError ? (
          <ErrorBlock error={preview.error} onRetry={() => void preview.refetch()} />
        ) : (
          p &&
          (p.count === 0 ? (
            <Note tone="info">Nenhuma atividade deste projeto foi enviada ao cliente em {formatDay(p.date)}.</Note>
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
                Entram só as atividades enviadas ao cliente nesse dia, agrupadas pela meta do site, mês a mês (fevereiro, depois março…; sem meta no fim), e dentro de cada meta na ordem do pipeline do projeto (os de dias anteriores, ainda em análise, ficam de fora). O botão
                baixa um rascunho (.eml): abra o arquivo, confira no Outlook e envie.
              </Note>
            </>
          ))
        )}
      </Box>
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
