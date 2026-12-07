import { Box, Button, Dialog, IconButton, Typography } from '@mui/material';
import { Check, Copy, X } from 'lucide-react';
import { useState } from 'react';

import { formatDateTime } from '@/lib/format';
import { Note } from '@/shared/ui/Feedback';
import { tokens } from '@/theme/tokens';

import type { AccessLink } from './types';

/** Shows a freshly issued access link so the admin can also send it by hand (WhatsApp, e-mail). */
export function AccessLinkDialog({ link, name, onClose }: { link: AccessLink | null; name: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <Dialog open={Boolean(link)} onClose={onClose} PaperProps={{ sx: { maxWidth: 520, p: { xs: 2.75, sm: 3.5 } } }} aria-labelledby="link-title">
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 2,
        }}
      >
        <Typography id="link-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
          Link de acesso de {name}
        </Typography>
        <IconButton aria-label="Fechar" onClick={onClose} size="small">
          <X size={18} />
        </IconButton>
      </Box>
      {link && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 2 }}>
          {link.emailSent ? (
            <Note tone="green">Enviamos o link por e-mail. Se preferir, copie e envie você mesmo.</Note>
          ) : (
            <Note tone="yellow">O e-mail não foi enviado (envio desligado ou indisponível). Copie o link e envie para a pessoa.</Note>
          )}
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
              data-testid="access-link"
              sx={{
                flex: 1,
                minWidth: 0,
                fontSize: 13,
                color: tokens.ink,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {link.url}
            </Box>
            <Button size="small" variant="outline" onClick={copy} startIcon={copied ? <Check /> : <Copy />}>
              {copied ? 'Copiado' : 'Copiar'}
            </Button>
          </Box>
          <Typography sx={{ fontSize: 13, color: tokens.muted }}>Vale até {formatDateTime(link.expiresAt)} e funciona uma única vez. Gerar outro link invalida este.</Typography>
        </Box>
      )}
    </Dialog>
  );
}
