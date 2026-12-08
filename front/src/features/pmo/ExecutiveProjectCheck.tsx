import { Box, Checkbox, CircularProgress, Tooltip } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { KeyboardEvent, MouseEvent } from 'react';

import { useArea } from '@/context/area';
import { api, errorMessage } from '@/shared/api/client';
import { StatusChip } from '@/shared/ui/Feedback';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { executiveProjectText } from './executiveProject';
import type { ExecutiveProject, PmoSite } from './types';

/**
 * The "Projeto executivo" cell of the PMTS list. It only matters while the PMTS waits for our
 * Pré-Solução (otherwise "—"). The admin ticks it when the executive project arrives; the PMO
 * account only reads it. The row opens the PMTS on click, so the box keeps its own clicks.
 */
export function ExecutiveProjectCheck({ site }: { site: PmoSite }) {
  const { canEdit } = useArea();
  const qc = useQueryClient();
  const toast = useToast();
  const set = useMutation({
    mutationFn: (has: boolean) => api.patch<{ id: string; executiveProject: ExecutiveProject }>(`/pmo/sites/${site.id}/executive-project`, { has }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pmo'] }),
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  if (site.nextStep !== 'SOLUTION')
    return (
      <Box component="span" sx={{ color: tokens.muted }}>
        —
      </Box>
    );

  const ep = site.executiveProject;
  const { label, who } = executiveProjectText(ep);
  if (!canEdit)
    return (
      <Tooltip title={who}>
        <span>
          <StatusChip label={label} tone={ep.has ? 'green' : 'yellow'} />
        </span>
      </Tooltip>
    );

  const keep = (e: MouseEvent | KeyboardEvent) => e.stopPropagation();
  return (
    <Tooltip title={who}>
      <Box component="label" onClick={keep} onKeyDown={keep} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, cursor: 'pointer', fontSize: 13 }}>
        {set.isPending ? (
          <CircularProgress size={18} sx={{ m: '3px' }} />
        ) : (
          <Checkbox
            checked={ep.has}
            onChange={(e) => set.mutate(e.target.checked)}
            inputProps={{ 'aria-label': `Projeto executivo do PMTS ${site.pmts}` }}
            sx={{ p: 0.25 }}
          />
        )}
        <Box component="span" sx={{ color: ep.has ? tokens.green : tokens.muted, fontWeight: 600 }}>
          {label}
        </Box>
      </Box>
    </Tooltip>
  );
}
