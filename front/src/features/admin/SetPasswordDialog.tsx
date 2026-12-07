import { Box, Button } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { useAuth } from '@/context/AuthContext';

import { generatePassword, PASSWORD_HINT, PASSWORD_RULE, PASSWORD_WEAK } from '@/lib/password';
import { api, ApiError } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { fieldError, TextInput } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { useToast } from '@/shared/ui/Toast';

import { CopyField } from './CopyField';

/**
 * Admin defines a new password for anyone. Someone else is signed out everywhere and must choose
 * their own password at the next login. For the admin's own account the password is final: they
 * are signed out and enter again with it.
 */
export function SetPasswordDialog({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { user: me, logout } = useAuth();
  const navigate = useNavigate();
  const own = me?.id === userId;
  const [password, setPassword] = useState(() => (own ? '' : generatePassword()));
  const [confirm, setConfirm] = useState('');
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => api.put(`/users/${userId}/password`, { password }),
    onSuccess: async () => {
      if (own) {
        // The server ended every session of this account, this one included.
        await logout();
        navigate('/entrar', { replace: true, state: { notice: 'Senha alterada. Entre com a nova senha.' } });
        return;
      }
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
      title={own ? 'Definir a minha senha' : `Definir senha de ${name}`}
      subtitle={own ? 'Sem código por e-mail: você entra de novo logo em seguida.' : 'Use para quem esqueceu a senha ou não recebeu o convite.'}
      onClose={onClose}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      error={save.isError && !fe ? save.error : null}
      submitLabel="Definir senha"
      submitDisabled={!password || weak || (own && confirm !== password)}
      maxWidth={500}
    >
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        <Box sx={{ flex: 1 }}>
          <TextInput
            label="Nova senha"
            type={own ? 'password' : 'text'}
            value={password}
            onValueChange={setPassword}
            help={PASSWORD_HINT}
            error={weak ? PASSWORD_WEAK : fieldError(fe, 'password')}
            autoComplete={own ? 'new-password' : 'off'}
            inputProps={{ spellCheck: false }}
          />
        </Box>
        {!own && (
          <Button variant="outline" startIcon={<RefreshCw />} onClick={() => setPassword(generatePassword())} sx={{ mt: 3.25, height: 40, flexShrink: 0 }}>
            Gerar
          </Button>
        )}
      </Box>
      {own && (
        <TextInput
          label="Repita a nova senha"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onValueChange={setConfirm}
          error={confirm.length > 0 && confirm !== password ? 'As senhas não conferem.' : null}
        />
      )}
      {own ? (
        <Note tone="info">Todas as suas sessões serão encerradas, inclusive esta. Entre de novo com a nova senha.</Note>
      ) : (
        <Note tone="info">É uma senha provisória: a pessoa é desconectada agora e, ao entrar com ela, precisa criar a própria senha.</Note>
      )}
    </FormDialog>
  );
}
