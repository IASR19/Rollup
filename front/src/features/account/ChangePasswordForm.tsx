import { Box, Button, CircularProgress } from '@mui/material';
import { ArrowRight } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';

import { useAuth } from '@/context/AuthContext';
import { PASSWORD_HINT, PASSWORD_RULE, PASSWORD_WEAK } from '@/lib/password';
import { ApiError, errorMessage, type SessionUser } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { TextInput } from '@/shared/ui/Fields';

/**
 * Own password change. `temporary` relabels the current password as the one received from the
 * admin. Other sessions end on the server; this one continues.
 */
export function ChangePasswordForm({
  temporary = false,
  submitLabel,
  onDone,
  extraActions,
}: {
  temporary?: boolean;
  submitLabel: string;
  onDone: (user: SessionUser) => void;
  extraActions?: ReactNode;
}) {
  const { changePassword } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const weak = next.length > 0 && !PASSWORD_RULE.test(next);
  const mismatch = confirm.length > 0 && confirm !== next;
  const same = next.length > 0 && next === current;
  const ready = current && next && confirm && !weak && !mismatch && !same;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setError(null);
    setBusy(true);
    try {
      onDone(await changePassword(current, next));
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const wrongCurrent = error instanceof ApiError && error.errorCode === 'PASSWORD_INCORRECT';

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      {error && !wrongCurrent ? <Note tone="red">{errorMessage(error)}</Note> : null}
      <TextInput
        label={temporary ? 'Senha provisória' : 'Senha atual'}
        type="password"
        autoComplete="current-password"
        value={current}
        onValueChange={setCurrent}
        help={temporary ? 'A senha que você recebeu do administrador.' : undefined}
        error={wrongCurrent ? errorMessage(error) : null}
        required
        autoFocus
      />
      <TextInput
        label="Nova senha"
        type="password"
        autoComplete="new-password"
        value={next}
        onValueChange={setNext}
        help={PASSWORD_HINT}
        error={weak ? PASSWORD_WEAK : same ? 'Escolha uma senha diferente da atual.' : null}
        required
      />
      <TextInput
        label="Repita a nova senha"
        type="password"
        autoComplete="new-password"
        value={confirm}
        onValueChange={setConfirm}
        error={mismatch ? 'As senhas não conferem.' : null}
        required
      />
      <Box sx={{ display: 'flex', gap: 1.25, justifyContent: 'flex-end', flexWrap: 'wrap', mt: 0.5 }}>
        {extraActions}
        <Button
          type="submit"
          variant="cta"
          disabled={busy || !ready}
          endIcon={busy ? <CircularProgress size={14} color="inherit" /> : <ArrowRight />}
          sx={{ height: 44 }}
        >
          {busy ? 'Salvando' : submitLabel}
        </Button>
      </Box>
    </Box>
  );
}
