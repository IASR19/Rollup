import { Button } from '@mui/material';
import { MessageCircle, MessageCircleOff } from 'lucide-react';
import { useState } from 'react';

import { useAiSettings, useUpdateAiSettings } from '@/features/ai-admin/queries';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Note } from '@/shared/ui/Feedback';
import { Muted } from '@/shared/ui/Layout';
import { useToast } from '@/shared/ui/Toast';

/** Turns the Rollup Bot off (and back on) for executors and admins: superadmins always keep it. */
export function ChatSwitch() {
  const settings = useAiSettings();
  const update = useUpdateAiSettings();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  // What the open dialog does: fixed on opening, so it does not change while it closes.
  const [turningOff, setTurningOff] = useState(true);
  if (settings.isError && !settings.data)
    return (
      <>
        <Muted small>Não foi possível ver se o chat está ligado.</Muted>
        <Button variant="outline" onClick={() => void settings.refetch()}>
          Tentar novamente
        </Button>
      </>
    );
  if (!settings.data) return null;
  const on = settings.data.chatEnabled;

  const confirm = () =>
    update.mutate(
      { chatEnabled: !turningOff },
      {
        onSuccess: () => {
          setOpen(false);
          toast(turningOff ? 'Chat desabilitado.' : 'Chat habilitado.');
        },
      },
    );

  return (
    <>
      <Button
        variant={on ? 'outline' : 'cta'}
        startIcon={on ? <MessageCircleOff size={16} /> : <MessageCircle size={16} />}
        onClick={() => {
          update.reset();
          setTurningOff(on);
          setOpen(true);
        }}
      >
        {on ? 'Desabilitar chat' : 'Habilitar chat'}
      </Button>
      <ConfirmDialog
        open={open}
        title={turningOff ? 'Desabilitar o chat?' : 'Habilitar o chat?'}
        confirmLabel={turningOff ? 'Desabilitar chat' : 'Habilitar chat'}
        danger={turningOff}
        busy={update.isPending}
        error={update.error}
        onConfirm={confirm}
        onClose={() => setOpen(false)}
      >
        {turningOff ? (
          <>
            <span>O chat com IA some para os executores e os administradores. Só o superadmin continua usando.</span>
            <span>As conversas ficam guardadas e voltam quando você habilitar de novo. A pré-revisão dos documentos continua funcionando.</span>
          </>
        ) : (
          <span>O chat com IA volta a aparecer para os executores e os administradores, com as conversas que eles já tinham.</span>
        )}
      </ConfirmDialog>
    </>
  );
}

/** Reminder on every tab while the chat is off. */
export function ChatOffNote() {
  const settings = useAiSettings();
  if (settings.data?.chatEnabled !== false) return null;
  return (
    <Note tone="yellow" sx={{ mb: 3 }}>
      O chat está desabilitado para executores e administradores. Só o superadmin está usando.
    </Note>
  );
}
