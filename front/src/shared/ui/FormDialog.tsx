import { Box, Button, Dialog, IconButton, Typography } from '@mui/material';
import { X } from 'lucide-react';
import { type FormEvent, type ReactNode, useId } from 'react';

import { errorMessage } from '@/shared/api/client';

import { Note } from './Feedback';

/** Standard form dialog: title, close, error note, Cancel + primary action. */
export function FormDialog({
  title,
  subtitle,
  onClose,
  onSubmit,
  busy = false,
  error,
  submitLabel,
  busyLabel = 'Salvando',
  submitDisabled = false,
  submitVariant = 'cta',
  maxWidth = 620,
  cancelLabel = 'Cancelar',
  dismissible = true,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  onSubmit: () => void;
  busy?: boolean;
  /** Error shown above the form (skip it when the error is shown per field). */
  error?: unknown;
  submitLabel: string;
  busyLabel?: string;
  submitDisabled?: boolean;
  submitVariant?: 'cta' | 'danger' | 'contained';
  maxWidth?: number;
  /** null hides the button (result dialogs that only need "Concluir"). */
  cancelLabel?: string | null;
  /**
   * false: clicking outside or pressing Esc does not close it (results shown only once, such as a
   * temporary password). The close button and the actions still do.
   */
  dismissible?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy && !submitDisabled) onSubmit();
  };
  return (
    <Dialog open onClose={busy || !dismissible ? undefined : onClose} PaperProps={{ sx: { maxWidth, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby={titleId}>
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 2,
          }}
        >
          <Box>
            <Typography id={titleId} variant="h2" component="h2" sx={{ fontSize: 20 }}>
              {title}
            </Typography>
            {subtitle && <Typography sx={{ color: 'text.secondary', fontSize: 14, mt: 0.5 }}>{subtitle}</Typography>}
          </Box>
          <IconButton aria-label="Fechar" onClick={onClose} size="small" disabled={busy}>
            <X size={18} />
          </IconButton>
        </Box>
        {error ? <Note tone="red">{errorMessage(error)}</Note> : null}
        {children}
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 1.25,
            borderTop: 1,
            borderColor: 'divider',
            pt: 2.5,
            mt: 0.5,
            flexWrap: 'wrap',
          }}
        >
          {cancelLabel !== null && (
            <Button variant="outline" onClick={onClose} disabled={busy}>
              {cancelLabel}
            </Button>
          )}
          <Button type="submit" variant={submitVariant} disabled={busy || submitDisabled}>
            {busy ? busyLabel : submitLabel}
          </Button>
        </Box>
      </Box>
    </Dialog>
  );
}
