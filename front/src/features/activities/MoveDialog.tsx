import { Box } from '@mui/material';
import { useState } from 'react';

import { EntryFields } from '@/features/board/ColumnEntryDialog';
import { isFilled, missingFor } from '@/features/board/drop';
import type { BoardColumnView, ColumnValues } from '@/features/board/types';
import { type ActivityState, STATE_LABEL } from '@/features/projects/types';
import { ApiError } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Note } from '@/shared/ui/Feedback';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { NextStepExecutorField, useNextStepExecutor } from './NextStepExecutor';
import { useMoveActivity } from './queries';
import { ACTION_LABEL, type ActivityCard, movePath } from './types';

/**
 * Admin moves a card on the board: in or out of On hold, or to a later column in the executor's
 * place (the executor forgot to). Says what gets recorded, what is not required, and who is told.
 * Straight into a created column of that step, it also asks for what the column wants (`column`).
 * On the client's approval it also asks who does the next step, when nobody is assigned.
 */
export function MoveDialog({ card, to, column, onClose }: { card: ActivityCard; to: ActivityState; column?: BoardColumnView; onClose: () => void }) {
  const toast = useToast();
  const move = useMoveActivity();
  const [values, setValues] = useState<ColumnValues>({});
  // The move itself may set the deadline (out of Bloqueada or On hold): the API checks it after the move.
  const missing = column ? missingFor({ ...column, requires: column.requires.filter((r) => r !== 'DUE_DATE') }, card) : null;
  const title = column?.title ?? STATE_LABEL[to];
  const path = movePath(card.state, to) ?? [];
  const waived = [
    path.includes('START') && !card.packageReady && 'o pacote de entrada pronto',
    path.includes('DELIVER') && !card.hasSubmission && 'o arquivo da entrega',
    path.includes('DELIVER') && 'a pré-revisão da IA (quando o documento pede)',
    path.includes('APPROVE') && 'o checklist da revisão',
  ].filter(Boolean) as string[];
  const holding = to === 'ON_HOLD';
  const approving = path.includes('CLIENT_APPROVE');
  const next = useNextStepExecutor(card, approving);
  const stale = move.error instanceof ApiError && move.error.errorCode === 'STALE_STATE';

  const submit = () =>
    move.mutate(
      { id: card.id, to, expectedState: card.state, nextPartnerId: next.nextPartnerId, ...(column && { columnId: column.key, values }) },
      {
        onSuccess: () => {
          toast(`${card.site.siteCode}: movida para "${title}".${card.partner ? ` Aviso enviado por e-mail a ${card.partner.name}.` : ''}`);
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
      confirmDisabled={stale || !next.ready || missing !== null || !isFilled(column?.fields ?? [], values)}
      onConfirm={submit}
      onClose={onClose}
      maxWidth={520}
    >
      <Box component="p" sx={{ m: 0 }}>
        De <strong>{STATE_LABEL[card.state]}</strong> para <strong>{title}</strong>
        {column && ` (etapa ${STATE_LABEL[to]})`}
        {path.length > 0 && ', no lugar do executor'}.
      </Box>
      {holding && (
        <Box component="p" sx={{ m: 0, mt: 1, color: tokens.label }}>
          O executor continua vendo a tarefa, mas não consegue iniciar. O prazo automático para de contar e recomeça do zero quando ela voltar para A fazer.
        </Box>
      )}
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
          ? `${card.partner.name} recebe um e-mail ${approving ? 'avisando que o cliente aprovou' : 'dizendo de onde para onde a tarefa foi e quem moveu'}.`
          : 'A tarefa não tem executor: ninguém é avisado.'}
        {next.step?.partner && next.step.partner.id !== card.partner?.id && ` ${next.step.partner.name} também recebe um e-mail, sobre a próxima etapa (${next.step.name}).`}
      </Box>
      {missing ? <Note tone="yellow">{missing}</Note> : column && <EntryFields fields={column.fields} values={values} onChange={setValues} />}
      {next.needed && <NextStepExecutorField state={next} />}
      {stale && (
        <Box component="p" sx={{ m: 0, mt: 1 }}>
          Feche e confira a situação atual antes de tentar de novo.
        </Box>
      )}
    </ConfirmDialog>
  );
}
