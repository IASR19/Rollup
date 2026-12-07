import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { Inbox, RefreshCw, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { errorMessage } from '@/shared/api/client';
import { noteTones, tokens } from '@/theme/tokens';

export function LoadingBlock({ label = 'Carregando', fullHeight = false }: { label?: string; fullHeight?: boolean }) {
  return (
    <Box
      role="status"
      aria-live="polite"
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1.5,
        py: 6,
        color: tokens.muted,
        minHeight: fullHeight ? '60vh' : undefined,
      }}
    >
      <CircularProgress size={18} thickness={5} />
      <Typography variant="body2">{label}…</Typography>
    </Box>
  );
}

export function ErrorBlock({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <Box
      role="alert"
      sx={{
        py: 5,
        px: 3,
        textAlign: 'center',
        color: noteTones.red.fg,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1.5,
      }}
    >
      <TriangleAlert size={22} />
      <Typography variant="body2">{errorMessage(error)}</Typography>
      {onRetry && (
        <Button variant="outline" size="small" onClick={onRetry} startIcon={<RefreshCw />}>
          Tentar novamente
        </Button>
      )}
    </Box>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <Box
      sx={{
        py: 6,
        px: 3.5,
        textAlign: 'center',
        color: tokens.muted,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1,
      }}
    >
      <Inbox size={22} style={{ opacity: 0.5 }} />
      <Typography variant="body2" sx={{ fontWeight: 600, color: tokens.label }}>
        {title}
      </Typography>
      {children && <Typography variant="caption">{children}</Typography>}
      {action && <Box sx={{ mt: 1 }}>{action}</Box>}
    </Box>
  );
}
