import { Box } from '@mui/material';

import { CheckLine } from '@/shared/ui/Fields';
import { tokens } from '@/theme/tokens';

import type { ChecklistItem } from './types';

/** The internal review's checklist: ticked = met. What is left unticked goes as not met. */
export function ReviewChecklist({
  items,
  met,
  onChange,
  help,
}: {
  items: ChecklistItem[];
  /** Ids of the items met. */
  met: string[];
  onChange: (met: string[]) => void;
  help: string;
}) {
  if (!items.length) return null;
  return (
    <Box role="group" aria-label="Checklist da revisão" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box sx={{ fontSize: 13, fontWeight: 600, color: tokens.label }}>Checklist da revisão</Box>
      <Box sx={{ fontSize: 13, color: tokens.muted }}>{help}</Box>
      {items.map((i) => (
        <CheckLine key={i.id} checked={met.includes(i.id)} onChange={(v) => onChange(v ? [...met, i.id] : met.filter((id) => id !== i.id))}>
          {i.label}
        </CheckLine>
      ))}
    </Box>
  );
}
