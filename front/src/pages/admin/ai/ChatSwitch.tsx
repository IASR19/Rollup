import { Box, Button, FormControlLabel, Radio, RadioGroup } from '@mui/material';
import { MessageCircle, MessageCircleOff } from 'lucide-react';
import { useState } from 'react';

import { useAiSettings, useUpdateAiSettings } from '@/features/ai-admin/queries';
import type { ChatAudience } from '@/features/ai-admin/types';
import { Note } from '@/shared/ui/Feedback';
import { FormDialog } from '@/shared/ui/FormDialog';
import { Muted } from '@/shared/ui/Layout';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

const OPTIONS: { value: ChatAudience; label: string; help: string }[] = [
  { value: 'EVERYONE', label: 'Todos', help: 'Executores, administradores e superadmins.' },
  { value: 'ADMINS', label: 'Só administradores', help: 'O chat some para os executores.' },
  { value: 'SUPERADMINS', label: 'Só superadmin', help: 'O chat some para os executores e os administradores.' },
];

/** Who has the Rollup Bot: everyone, only the admins, or only the superadmins (who always keep it). */
export function ChatSwitch() {
  const settings = useAiSettings();
  const update = useUpdateAiSettings();
  const toast = useToast();
  /** What is picked in the open dialog (null: closed). */
  const [picked, setPicked] = useState<ChatAudience | null>(null);
  if (settings.isError && !settings.data)
    return (
      <>
        <Muted small>Não foi possível ver quem tem acesso ao chat.</Muted>
        <Button variant="outline" onClick={() => void settings.refetch()}>
          Tentar novamente
        </Button>
      </>
    );
  if (!settings.data) return null;
  const current = settings.data.chatAudience;
  const labelOf = (a: ChatAudience) => OPTIONS.find((o) => o.value === a)!.label;

  return (
    <>
      <Button
        variant="outline"
        startIcon={current === 'SUPERADMINS' ? <MessageCircleOff size={16} /> : <MessageCircle size={16} />}
        onClick={() => {
          update.reset();
          setPicked(current);
        }}
      >
        Acesso ao chat: {labelOf(current)}
      </Button>
      {picked && (
        <FormDialog
          title="Quem pode usar o chat com IA?"
          onClose={() => setPicked(null)}
          onSubmit={() =>
            update.mutate(
              { chatAudience: picked },
              {
                onSuccess: () => {
                  toast(`Acesso ao chat: ${labelOf(picked)}.`);
                  setPicked(null);
                },
              },
            )
          }
          busy={update.isPending}
          error={update.error}
          submitLabel="Salvar"
          submitDisabled={picked === current}
          maxWidth={520}
        >
          <RadioGroup aria-label="Quem pode usar o chat com IA" value={picked} onChange={(e) => setPicked(e.target.value as ChatAudience)} sx={{ gap: 1.5 }}>
            {OPTIONS.map((o) => (
              <FormControlLabel
                key={o.value}
                value={o.value}
                disabled={update.isPending}
                control={<Radio size="small" sx={{ py: 0 }} />}
                sx={{ alignItems: 'flex-start', m: 0 }}
                label={
                  <>
                    <Box component="span" sx={{ display: 'block', fontSize: 14, fontWeight: 600, color: tokens.ink }}>
                      {o.label}
                    </Box>
                    <Box component="span" sx={{ display: 'block', fontSize: 13, color: tokens.muted }}>
                      {o.help}
                    </Box>
                  </>
                }
              />
            ))}
          </RadioGroup>
          <Muted small>Quem perde o acesso não perde as conversas: elas voltam quando você liberar de novo. A pré-revisão dos documentos continua funcionando.</Muted>
        </FormDialog>
      )}
    </>
  );
}

/** Reminder on every tab while someone is left without the chat. */
export function ChatOffNote() {
  const audience = useAiSettings().data?.chatAudience;
  if (!audience || audience === 'EVERYONE') return null;
  return (
    <Note tone="yellow" sx={{ mb: 3 }}>
      {audience === 'ADMINS'
        ? 'O chat está liberado só para os administradores. Os executores não têm acesso.'
        : 'O chat está desabilitado para executores e administradores. Só o superadmin está usando.'}
    </Note>
  );
}
