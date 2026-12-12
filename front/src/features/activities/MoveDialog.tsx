import { Box } from '@mui/material';

import { type ActivityState, STATE_LABEL } from '@/features/projects/types';
import { ApiError } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { useMoveActivity } from './queries';
import { ACTION_LABEL, type ActivityCard, movePath } from './types';

/**
 * Admin moves a card to a later column of the board in the executor's place (the executor forgot
 * to). Says what gets recorded, what is not required, and who is told.
 */
export function MoveDialog({ card, to, onClose }: { card: ActivityCard; to: ActivityState; onClose: () => void }) {
  const toast = useToast();
  const move = useMoveActivity();
  const path = movePath(card.state, to) ?? [];
  const waived = [
    path.includes('START') && !card.packageReady && 'o pacote de entrada pronto',
    path.includes('DELIVER') && !card.hasSubmission && 'o arquivo da entrega',
    path.includes('DELIVER') && 'a pré-revisão da IA (quando o documento pede)',
    path.includes('APPROVE') && 'o checklist da revisão',
  ].filter(Boolean) as string[];
  const stale = move.error instanceof ApiError && move.error.errorCode === 'STALE_STATE';

  const submit = () =>
    move.mutate(
      { id: card.id, to, expectedState: card.state },
      {
        onSuccess: () => {
          toast(`${card.site.siteCode}: movida para "${STATE_LABEL[to]}".${card.partner ? ` Aviso enviado por e-mail a ${card.partner.name}.` : ''}`);
          onClose();
        },
      },
    );

  return (
    <ConfirmDialog
      open
      title={`Mover ${card.site.siteCode} · ${card.deliverable.name}`}
      confirmLabel="Mover"
      busy={move.isPending}
      error={move.error}
      confirmDisabled={stale}
      onConfirm={submit}
      onClose={onClose}
      maxWidth={520}
    >
      <Box component="p" sx={{ m: 0 }}>
        De <strong>{STATE_LABEL[card.state]}</strong> para <strong>{STATE_LABEL[to]}</strong>, no lugar do executor.
      </Box>
      {path.length > 1 && (
        <Box component="p" sx={{ m: 0, mt: 1, color: tokens.label }}>
          Fica no histórico como: {path.map((a) => ACTION_LABEL[a]).join(' → ')}.
        </Box>
      )}
      {waived.length > 0 && (
        <Box component="p" sx={{ m: 0, mt: 1, color: tokens.label }}>
          Não são exigidos: {waived.join(', ')}.
        </Box>
      )}
      <Box component="p" sx={{ m: 0, mt: 1, color: tokens.label }}>
        {card.partner
          ? `${card.partner.name} recebe um e-mail dizendo de onde para onde a tarefa foi e quem moveu.`
          : 'A tarefa não tem executor: ninguém é avisado.'}
      </Box>
      {stale && (
        <Box component="p" sx={{ m: 0, mt: 1 }}>
          Feche e confira a situação atual antes de tentar de novo.
        </Box>
      )}
    </ConfirmDialog>
  );
}
