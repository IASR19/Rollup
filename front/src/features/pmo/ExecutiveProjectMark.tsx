import { Box, ButtonBase, Tooltip } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { KeyboardEvent, MouseEvent } from 'react';

import { useArea } from '@/context/area';
import { api, errorMessage } from '@/shared/api/client';
import { StatusChip } from '@/shared/ui/Feedback';
import { useToast } from '@/shared/ui/Toast';
import { chipTones, tokens } from '@/theme/tokens';

import { executiveProjectText } from './executiveProject';
import { EXECUTIVE_HELP, EXECUTIVE_LABEL, EXECUTIVE_STATUSES, EXECUTIVE_TONE, type ExecutiveProject, type ExecutiveStatus, NEXT_STEP_LABEL, type NextStep } from './types';

/**
 * The "Projeto executivo" of a PMTS, in the PMTS list and in the sites of a project. It only
 * matters while the PMTS waits for our Pré-Solução (otherwise "—"). The admin picks one of three
 * marks with one click: "A conferir" (nobody looked), "Pendente" (looked, it is missing: ask the
 * client) or "Temos". The PMO account only reads it. The row opens on click, so the control keeps
 * its own clicks.
 */
export function ExecutiveProjectMark({ id, pmts, nextStep, value }: { id: string; pmts: string; nextStep: NextStep | null; value: ExecutiveProject }) {
  const { canEdit } = useArea();
  const qc = useQueryClient();
  const toast = useToast();
  const set = useMutation({
    mutationFn: (status: ExecutiveStatus) => api.patch<{ id: string; executiveProject: ExecutiveProject }>(`/pmo/sites/${id}/executive-project`, { status }),
    onSuccess: () =>
      Promise.all([qc.invalidateQueries({ queryKey: ['pmo'] }), qc.invalidateQueries({ queryKey: ['sites'] }), qc.invalidateQueries({ queryKey: ['projects', 'overview'] })]),
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  if (nextStep !== 'SOLUTION')
    return (
      <Tooltip describeChild title={nextStep ? `Só conta enquanto falta fazer a Pré-Solução. Hoje: ${NEXT_STEP_LABEL[nextStep]}.` : 'Só conta enquanto falta fazer a Pré-Solução.'}>
        <Box component="span" sx={{ color: tokens.muted }}>
          —
        </Box>
      </Tooltip>
    );

  const { label, help, who } = executiveProjectText(value);
  if (!canEdit)
    return (
      <Tooltip describeChild title={`${help}. ${who}`}>
        <span>
          <StatusChip label={label} tone={EXECUTIVE_TONE[value.status]} />
        </span>
      </Tooltip>
    );

  // While saving, the chosen mark shows already (it is the one the server will answer with).
  const current = set.isPending && set.variables ? set.variables : value.status;
  const keep = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();
  return (
    <Box
      role="group"
      aria-label={`Projeto executivo do PMTS ${pmts}`}
      aria-busy={set.isPending}
      onClick={keep}
      onKeyDown={keep}
      sx={{ display: 'inline-flex', border: `1px solid ${tokens.line}`, borderRadius: '6px', overflow: 'hidden', opacity: set.isPending ? 0.7 : 1 }}
    >
      {EXECUTIVE_STATUSES.map((status, i) => {
        const on = current === status;
        const tone = chipTones[EXECUTIVE_TONE[status]];
        return (
          <Tooltip key={status} describeChild title={on ? `${EXECUTIVE_HELP[status]}. ${who}` : EXECUTIVE_HELP[status]} disableInteractive>
            <ButtonBase
              aria-pressed={on}
              disabled={set.isPending}
              onClick={() => !on && set.mutate(status)}
              sx={{
                px: 1,
                py: 0.5,
                fontSize: 12,
                fontWeight: on ? 700 : 500,
                whiteSpace: 'nowrap',
                color: on ? tone.fg : tokens.muted,
                background: on ? tone.bg : 'transparent',
                borderLeft: i ? `1px solid ${tokens.line}` : 'none',
                '&:hover': { background: on ? tone.bg : tokens.soft },
                '&.Mui-focusVisible': { outline: `2px solid ${tokens.primary}`, outlineOffset: -2 },
              }}
            >
              {EXECUTIVE_LABEL[status]}
            </ButtonBase>
          </Tooltip>
        );
      })}
    </Box>
  );
}
