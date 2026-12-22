import { Button, CircularProgress, type SxProps, type Theme } from '@mui/material';
import { FileDown } from 'lucide-react';
import { useState } from 'react';

import { errorMessage } from '@/shared/api/client';

import { useToast } from './Toast';

/**
 * "Exportar Excel": downloads the rows the screen is showing, with its filters (every page, not
 * just the one on screen). `onExport` builds and downloads the file.
 */
export function ExportButton({
  onExport,
  disabled,
  label = 'Exportar Excel',
  size = 'small',
  sx,
}: {
  onExport: () => Promise<void>;
  disabled?: boolean;
  label?: string;
  size?: 'small' | 'medium';
  sx?: SxProps<Theme>;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await onExport();
    } catch (err) {
      toast(`Não foi possível exportar: ${errorMessage(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      variant="outline"
      size={size}
      startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <FileDown size={15} />}
      disabled={disabled || busy}
      onClick={run}
      sx={sx}
    >
      {busy ? 'Exportando…' : label}
    </Button>
  );
}
