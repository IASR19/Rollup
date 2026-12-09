import { Box, Button, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import { X } from 'lucide-react';
import type { FormEvent, ReactNode } from 'react';

import { ActionBar } from '@/shared/ui/Layout';
import { tokens } from '@/theme/tokens';

/** Small form dialog of the AI management screens: title, body, Cancel + one submit button. */
export function DialogShell({
  id,
  title,
  intro,
  children,
  submitLabel,
  danger = false,
  busy,
  canSubmit = true,
  onClose,
  onSubmit,
}: {
  id: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  submitLabel: string;
  danger?: boolean;
  busy: boolean;
  canSubmit?: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (canSubmit && !busy) onSubmit();
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} PaperProps={{ sx: { maxWidth: 520, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby={id}>
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
          <Box>
            <Typography id={id} variant="h2" component="h2" sx={{ fontSize: 20 }}>
              {title}
            </Typography>
            {intro && <Typography sx={{ color: tokens.muted, fontSize: 13.5, mt: 0.5 }}>{intro}</Typography>}
          </Box>
          <IconButton aria-label="Fechar" onClick={onClose} size="small" disabled={busy}>
            <X size={18} />
          </IconButton>
        </Box>
        {children}
        <ActionBar>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" variant={danger ? 'danger' : 'cta'} disabled={!canSubmit || busy} startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined}>
            {submitLabel}
          </Button>
        </ActionBar>
      </Box>
    </Dialog>
  );
}
