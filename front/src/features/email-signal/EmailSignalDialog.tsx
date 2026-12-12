import { Box, Button } from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { useState } from 'react';

import { download } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { FormDialog } from '@/shared/ui/FormDialog';
import { Between } from '@/shared/ui/Layout';
import { ErrorBlock, LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { type SignalTarget, signalQuery, useSignalPreview } from './api';

/**
 * "Sinalizar via e-mail": shows what goes out (Para, Cc, assunto, corpo) and downloads the .eml
 * draft that Outlook opens ready to send. One executor at a time (decision I109).
 */
export function EmailSignalDialog({ target, onClose }: { target: SignalTarget; onClose: () => void }) {
  const preview = useSignalPreview(target, true);
  const eml = useMutation({ mutationFn: () => download('/email-signal/eml', signalQuery(target)) });
  const p = preview.data;

  return (
    <FormDialog
      title="Sinalizar via e-mail"
      subtitle={p ? `${p.executor} · ${p.count === 1 ? '1 tarefa' : `${p.count} tarefas`}` : undefined}
      onClose={onClose}
      onSubmit={() => eml.mutate()}
      busy={eml.isPending}
      busyLabel="Gerando"
      submitLabel="Abrir no Outlook"
      submitDisabled={!p}
      error={eml.error}
      cancelLabel="Fechar"
      maxWidth={760}
    >
      {preview.isLoading ? (
        <LoadingBlock />
      ) : preview.isError ? (
        <ErrorBlock error={preview.error} onRetry={() => void preview.refetch()} />
      ) : (
        p && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {p.missingRecipient && (
              <Note tone="yellow">
                {p.executor} não tem login no Rollup, então não há e-mail para o “Para”. Preencha o destinatário no Outlook ou cadastre o acesso dele
                em Executores.
              </Note>
            )}
            {p.missingPrice && (
              <Note tone="yellow">
                Há documento desta demanda sem valor no projeto: o e-mail mostra “a definir”. Defina os valores em Projetos → Configuração.
              </Note>
            )}
            <Between label="Para" value={p.to.join('; ') || '—'} />
            <Between label="Cc" value={p.cc.join('; ') || '— (sem cópia: ajuste em Controle de e-mail)'} />
            <Between label="Assunto" value={p.subject} />
            <Box
              component="iframe"
              title="Prévia do e-mail"
              // No scripts, no navigation: only the rendered body (already escaped by the API).
              sandbox=""
              srcDoc={p.html}
              sx={{ width: '100%', height: 280, border: `1px solid ${tokens.line}`, borderRadius: '6px', background: '#fff' }}
            />
            <Note tone="info">
              O botão baixa um rascunho (.eml). Abra o arquivo baixado: o Outlook mostra o e-mail pronto, é só conferir e enviar.
            </Note>
          </Box>
        )
      )}
    </FormDialog>
  );
}

/** The button + its dialog, for the screens where a task already has an executor. */
export function EmailSignalButton({ target, size = 'medium', label = 'Sinalizar via e-mail' }: { target: SignalTarget; size?: 'small' | 'medium'; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size={size} startIcon={<Mail size={16} />} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && <EmailSignalDialog target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

/** After a bulk assign: the e-mail of that executor's demand is one click away. */
export function AssignedNote({ name, target, onDismiss }: { name: string; target: SignalTarget; onDismiss: () => void }) {
  return (
    <Note tone="green" sx={{ mb: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
        <Box component="span" sx={{ flex: '1 1 240px' }}>
          Tarefas atribuídas a {name}. Quer avisar o executor e o time por e-mail?
        </Box>
        <EmailSignalButton size="small" target={target} />
        <Button size="small" variant="link" onClick={onDismiss}>
          Dispensar
        </Button>
      </Box>
    </Note>
  );
}
