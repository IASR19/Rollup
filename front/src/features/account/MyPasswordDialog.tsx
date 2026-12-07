import { Box, Dialog, IconButton, Typography } from '@mui/material';
import { X } from 'lucide-react';

import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { ChangePasswordForm } from './ChangePasswordForm';

/** "Minha senha" (sidebar): any signed-in person changes their own password. */
export function MyPasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog open={open} onClose={onClose} PaperProps={{ sx: { maxWidth: 460, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="my-password-title">
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, mb: 2 }}>
        <Box>
          <Typography id="my-password-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
            Minha senha
          </Typography>
          <Typography sx={{ color: tokens.muted, fontSize: 13.5, mt: 0.5 }}>Ao trocar, as sessões abertas em outros aparelhos são encerradas.</Typography>
        </Box>
        <IconButton aria-label="Fechar" onClick={onClose} size="small">
          <X size={18} />
        </IconButton>
      </Box>
      {open && (
        <ChangePasswordForm
          submitLabel="Trocar senha"
          onDone={() => {
            toast('Senha alterada.');
            onClose();
          }}
        />
      )}
    </Dialog>
  );
}
