import { Box } from '@mui/material';
import { useState } from 'react';

import { useLookups } from '@/features/projects/queries';
import { CheckLine, SelectInput } from '@/shared/ui/Fields';
import { tokens } from '@/theme/tokens';

import type { ActivityCard } from './types';

/**
 * Client approval: the next steps of the site need someone to be told (more than one when they run
 * in parallel, like PPI and BOQ after the Pré-Solução). For each one with no executor, the admin
 * chooses one now, or explicitly leaves them all for later. `approving` = the action being
 * confirmed registers the client's approval.
 */
export function useNextStepExecutor(card: Pick<ActivityCard, 'nextSteps'>, approving: boolean) {
  const [partnerIds, setPartnerIds] = useState<Record<string, string>>({});
  const [later, setLater] = useState(false);
  const steps = approving ? card.nextSteps : [];
  const unassigned = steps.filter((s) => !s.partner);
  const chosen = later ? [] : unassigned.filter((s) => partnerIds[s.id]);
  return {
    steps,
    unassigned,
    needed: unassigned.length > 0,
    /** The confirmation waits for a choice on every step without executor (or "associar depois"). */
    ready: later || unassigned.every((s) => partnerIds[s.id]),
    nextPartners: chosen.length ? chosen.map((s) => ({ activityId: s.id, partnerId: partnerIds[s.id] })) : undefined,
    partnerIds,
    setPartner: (stepId: string, partnerId: string) => setPartnerIds((m) => ({ ...m, [stepId]: partnerId })),
    later,
    setLater,
    /** One line per person who already does a next step and is told by e-mail, besides `except`. */
    recipients: (except: string | null | undefined) => recipientsOf(steps, except),
  };
}

function recipientsOf(steps: ActivityCard['nextSteps'], except: string | null | undefined): string[] {
  const byPartner = new Map<string, { name: string; steps: string[] }>();
  for (const s of steps)
    if (s.partner && s.partner.id !== except) {
      const entry = byPartner.get(s.partner.id) ?? { name: s.partner.name, steps: [] };
      entry.steps.push(s.name);
      byPartner.set(s.partner.id, entry);
    }
  return [...byPartner.values()].map(
    (p) => `${p.name} também recebe um e-mail, sobre ${p.steps.length === 1 ? `a próxima etapa (${p.steps[0]})` : `as próximas etapas (${p.steps.join(' e ')})`}.`,
  );
}

export type NextStepExecutorState = ReturnType<typeof useNextStepExecutor>;

/** Asks who does each next step with nobody assigned (only rendered when there is one). */
export function NextStepExecutorField({ state }: { state: NextStepExecutorState }) {
  const lookups = useLookups();
  if (!state.unassigned.length) return null;
  const partners = (lookups.data?.partners ?? []).filter((p) => p.active);
  const many = state.unassigned.length > 1;
  return (
    <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 1.25, color: tokens.label }}>
      {state.unassigned.map((step, i) => (
        <SelectInput
          key={step.id}
          label={`Quem vai fazer ${step.name}?`}
          value={state.later ? '' : (state.partnerIds[step.id] ?? '')}
          onValueChange={(v) => state.setPartner(step.id, v)}
          disabled={state.later}
          placeholder="Escolha o executor"
          help={
            i === state.unassigned.length - 1
              ? `${many ? 'As próximas etapas deste site estão' : 'A próxima etapa deste site está'} sem executor. Quem você escolher é associado e avisado por e-mail.`
              : undefined
          }
          options={partners.map((p) => ({ value: p.id, label: p.name }))}
        />
      ))}
      <CheckLine checked={state.later} onChange={state.setLater}>
        Associar depois (a pessoa é avisada quando você atribuir)
      </CheckLine>
    </Box>
  );
}
