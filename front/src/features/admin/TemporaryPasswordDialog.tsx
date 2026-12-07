import { Typography } from '@mui/material';

import { Note } from '@/shared/ui/Feedback';
import { FormDialog } from '@/shared/ui/FormDialog';
import { tokens } from '@/theme/tokens';

import { CopyField } from './CopyField';

export interface TemporaryAccess {
  name: string;
  email: string;
  password: string;
}

/** Shown once after a manual executor sign-up: the admin hands the access over. */
export function TemporaryPasswordDialog({ access, onClose }: { access: TemporaryAccess; onClose: () => void }) {
  const loginUrl = `${window.location.origin}/entrar`;
  return (
    <FormDialog title={`Acesso de ${access.name}`} onClose={onClose} onSubmit={onClose} submitLabel="Concluir" cancelLabel={null} dismissible={false} maxWidth={520}>
      <Note tone="yellow">Esta senha aparece só agora. Copie e envie para a pessoa; no primeiro acesso ela cria uma senha própria.</Note>
      <CopyField label="Endereço" value={loginUrl} />
      <CopyField label="E-mail (login)" value={access.email} />
      <CopyField label="Senha provisória" value={access.password} testId="temporary-password" />
      <Typography sx={{ fontSize: 13, color: tokens.muted }}>Perdeu a senha? Em Executores, use “Definir senha” para gerar outra.</Typography>
    </FormDialog>
  );
}
