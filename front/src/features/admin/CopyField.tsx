import { Box, Button } from '@mui/material';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

import { tokens } from '@/theme/tokens';

/** Read-only value with a copy button (links, temporary passwords). */
export function CopyField({ value, label, testId }: { value: string; label?: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <Box>
      {label && <Box sx={{ fontSize: 12.5, fontWeight: 600, color: tokens.label, mb: 0.75 }}>{label}</Box>}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          border: `1px solid ${tokens.line}`,
          borderRadius: `${tokens.radiusSm}px`,
          background: tokens.soft,
          p: 1,
          pl: 1.5,
        }}
      >
        <Box
          component="code"
          data-testid={testId}
          sx={{ flex: 1, minWidth: 0, fontSize: 13.5, color: tokens.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {value}
        </Box>
        <Button size="small" variant="outline" onClick={copy} startIcon={copied ? <Check /> : <Copy />}>
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
      </Box>
    </Box>
  );
}
