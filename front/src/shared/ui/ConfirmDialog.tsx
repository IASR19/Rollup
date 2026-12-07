import { Box, Button, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

import { errorMessage } from '@/shared/api/client';
import { tokens } from '@/theme/tokens';

import { Note } from './Feedback';

/**
 * Explicit confirmation (design: .confirm-dialog). Used for destructive or irreversible actions.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  confirmIcon,
  cancelLabel = 'Voltar',
  danger = false,
  busy = false,
  confirmDisabled = false,
  onConfirm,
  onClose,
  maxWidth = 480,
  error,
}: {
  open: boolean;
  title: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  confirmIcon?: ReactNode;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  maxWidth?: number;
  /** Failure of the confirmed action, shown inside the dialog. */
  error?: unknown;
}) {
  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} PaperProps={{ sx: { maxWidth, p: { xs: 2.75, sm: 3.5 } } }} aria-labelledby="confirm-title">
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 2,
        }}
      >
        <Typography
          id="confirm-title"
          component="h2"
          sx={{
            fontFamily: tokens.fontDisplay,
            fontSize: 20,
            fontWeight: 800,
            letterSpacing: '-0.02em',
          }}
        >
          {title}
        </Typography>
        <IconButton aria-label="Fechar" onClick={onClose} disabled={busy} size="small">
          <X size={18} />
        </IconButton>
      </Box>
      <Box
        sx={{
          fontSize: 14,
          color: tokens.muted,
          my: 2,
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        }}
      >
        {error ? <Note tone="red">{errorMessage(error)}</Note> : null}
        {children}
      </Box>
      <Box
        sx={{
          borderTop: `1px solid ${tokens.line}`,
          mt: 3,
          pt: 2.5,
          display: 'flex',
          justifyContent: 'flex-end',
          gap: 1.25,
          flexWrap: 'wrap',
        }}
      >
        <Button variant="outline" onClick={onClose} disabled={busy}>
          {cancelLabel}
        </Button>
        <Button
          variant={danger ? 'danger' : 'cta'}
          onClick={onConfirm}
          disabled={busy || confirmDisabled}
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : confirmIcon}
        >
          {confirmLabel}
        </Button>
      </Box>
    </Dialog>
  );
}

/** Review box used inside dialogs (design: .review-box). */
export function ReviewBox({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        border: `1px solid ${tokens.line}`,
        background: tokens.soft,
        p: 2,
        borderRadius: '6px',
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        color: tokens.ink,
      }}
    >
      {children}
    </Box>
  );
}
