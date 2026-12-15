import { Box } from '@mui/material';
import { useState } from 'react';

import { useLookups } from '@/features/projects/queries';
import { CheckLine, SelectInput } from '@/shared/ui/Fields';
import { tokens } from '@/theme/tokens';

import type { ActivityCard } from './types';

/**
 * Client approval: the next step of the site needs someone to be told. With no executor there, the
 * admin chooses one now, or explicitly leaves it for later. `approving` = the action being
 * confirmed registers the client's approval.
 */
export function useNextStepExecutor(card: Pick<ActivityCard, 'nextStep'>, approving: boolean) {
  const [partnerId, setPartnerId] = useState('');
  const [later, setLater] = useState(false);
  const step = approving ? card.nextStep : null;
  const needed = !!step && !step.partner;
  return {
    step,
    needed,
    /** The confirmation waits for a choice. */
    ready: !needed || later || partnerId !== '',
    nextPartnerId: needed && !later && partnerId ? partnerId : undefined,
    partnerId,
    setPartnerId,
    later,
    setLater,
  };
}

export type NextStepExecutorState = ReturnType<typeof useNextStepExecutor>;

/** Asks who does the next step (only rendered when nobody is assigned to it). */
export function NextStepExecutorField({ state }: { state: NextStepExecutorState }) {
  const lookups = useLookups();
  if (!state.step) return null;
  const partners = (lookups.data?.partners ?? []).filter((p) => p.active);
  return (
    <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 1.25, color: tokens.label }}>
      <SelectInput
        label={`Quem vai fazer ${state.step.name}?`}
        value={state.later ? '' : state.partnerId}
        onValueChange={state.setPartnerId}
        disabled={state.later}
        placeholder="Escolha o executor"
        help="A próxima etapa deste site está sem executor. Quem você escolher é associado e avisado por e-mail."
        options={partners.map((p) => ({ value: p.id, label: p.name }))}
      />
      <CheckLine checked={state.later} onChange={state.setLater}>
        Associar depois (a pessoa é avisada quando você atribuir)
      </CheckLine>
    </Box>
  );
}
