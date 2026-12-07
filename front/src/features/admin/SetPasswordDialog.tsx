import { Box, Button } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';

import { generatePassword, PASSWORD_HINT, PASSWORD_RULE, PASSWORD_WEAK } from '@/lib/password';
import { api, ApiError } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { fieldError, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { useToast } from '@/shared/ui/Toast';

import { CopyField } from './CopyField';

/**
 * Admin defines a new password for someone (never for themselves). The person is signed out
 * everywhere and must choose their own password at the next login.
 */
export function SetPasswordDialog({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [password, setPassword] = useState(() => generatePassword());
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => api.put(`/users/${userId}/password`, { password }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['users'] });
      await qc.invalidateQueries({ queryKey: ['partners'] });
      setSaved(true);
    },
  });
  const weak = password.length > 0 && !PASSWORD_RULE.test(password);
  const fe = save.error instanceof ApiError ? save.error.fieldErrors : undefined;

  if (saved)
    return (
      <FormDialog
        title={`Senha de ${name} definida`}
        onClose={onClose}
        onSubmit={() => {
          toast('Senha definida.');
          onClose();
        }}
        submitLabel="Concluir"
        cancelLabel={null}
        dismissible={false}
        maxWidth={500}
      >
        <Note tone="green">As sessões abertas foram encerradas. No próximo acesso, {name.split(' ')[0]} vai precisar criar uma senha própria.</Note>
        <CopyField label="Senha provisória" value={password} testId="set-password-value" />
      </FormDialog>
    );

  return (
    <FormDialog
      title={`Definir senha de ${name}`}
      subtitle="Use para quem esqueceu a senha ou não recebeu o convite."
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.isError && !fe ? save.error : null}
      submitLabel="Definir senha"
      submitDisabled={!password || weak}
      maxWidth={500}
    >
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        <Box sx={{ flex: 1 }}>
          <TextInput
            label="Nova senha"
            value={password}
            onValueChange={setPassword}
            help={PASSWORD_HINT}
            error={weak ? PASSWORD_WEAK : fieldError(fe, 'password')}
            autoComplete="off"
            inputProps={{ spellCheck: false }}
          />
        </Box>
        <Button variant="outline" startIcon={<RefreshCw />} onClick={() => setPassword(generatePassword())} sx={{ mt: 3.25, height: 40, flexShrink: 0 }}>
          Gerar
        </Button>
      </Box>
      <Note tone="info">É uma senha provisória: a pessoa é desconectada agora e, ao entrar com ela, precisa criar a própria senha.</Note>
    </FormDialog>
  );
}
