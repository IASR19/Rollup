import { Box, Button, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import { ArrowRight, MailCheck, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

import { useAuth } from '@/context/AuthContext';
import { PASSWORD_HINT, PASSWORD_RULE, PASSWORD_WEAK } from '@/lib/password';
import { ApiError, errorMessage } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { TextInput } from '@/shared/ui/Fields';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

const RESEND_SECONDS = 60;

/**
 * "Minha senha" (sidebar): any signed-in person changes their own password at any time, confirmed
 * by a six-digit code sent to their e-mail. Other sessions end; this one goes on.
 */
export function MyPasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} PaperProps={{ sx: { maxWidth: 460, width: '100%', p: { xs: 2.5, sm: 3.5 } } }} aria-labelledby="my-password-title">
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2, mb: 2 }}>
        <Box>
          <Typography id="my-password-title" variant="h2" component="h2" sx={{ fontSize: 20 }}>
            Minha senha
          </Typography>
          <Typography sx={{ color: tokens.muted, fontSize: 13.5, mt: 0.5 }}>Para sua segurança, a troca é confirmada por um código enviado ao seu e-mail.</Typography>
        </Box>
        <IconButton aria-label="Fechar" onClick={onClose} size="small">
          <X size={18} />
        </IconButton>
      </Box>
      {open && <CodeFlow onDone={onClose} />}
    </Dialog>
  );
}

function CodeFlow({ onDone }: { onDone: () => void }) {
  const { user, requestPasswordCode, confirmPasswordChange } = useAuth();
  const toast = useToast();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [code, setCode] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await requestPasswordCode();
      setSentTo(res.email);
      setCooldown(RESEND_SECONDS);
      setCode('');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const codeValid = /^\d{6}$/.test(code);
  const weak = next.length > 0 && !PASSWORD_RULE.test(next);
  const mismatch = confirm.length > 0 && confirm !== next;
  const ready = codeValid && next && confirm && !weak && !mismatch;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setError(null);
    setBusy(true);
    try {
      await confirmPasswordChange(code, next);
      toast('Senha alterada.');
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const codeError = error instanceof ApiError && error.errorCode === 'PASSWORD_CODE_INVALID';

  if (!sentTo)
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        {error ? <Note tone="red">{errorMessage(error)}</Note> : null}
        <Typography sx={{ fontSize: 14, color: tokens.ink, lineHeight: 1.6 }}>
          Vamos enviar um código de 6 dígitos para <strong>{user?.email}</strong>. Ele vale por 15 minutos.
        </Typography>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="cta" onClick={send} disabled={busy} startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <MailCheck />} sx={{ height: 44 }}>
            {busy ? 'Enviando' : 'Enviar código'}
          </Button>
        </Box>
      </Box>
    );

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      <Note tone="green">
        Enviamos o código para <strong>{sentTo}</strong>. Confira também a caixa de spam.
      </Note>
      {error && !codeError ? <Note tone="red">{errorMessage(error)}</Note> : null}
      <TextInput
        label="Código recebido por e-mail"
        value={code}
        onValueChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
        error={codeError ? errorMessage(error) : null}
        inputProps={{ inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 6, style: { letterSpacing: '.3em', fontVariantNumeric: 'tabular-nums' } }}
        required
        autoFocus
      />
      <TextInput label="Nova senha" type="password" autoComplete="new-password" value={next} onValueChange={setNext} help={PASSWORD_HINT} error={weak ? PASSWORD_WEAK : null} required />
      <TextInput
        label="Repita a nova senha"
        type="password"
        autoComplete="new-password"
        value={confirm}
        onValueChange={setConfirm}
        error={mismatch ? 'As senhas não conferem.' : null}
        required
      />
      <Box sx={{ display: 'flex', gap: 1.25, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', mt: 0.5 }}>
        <Button variant="link" onClick={send} disabled={busy || cooldown > 0}>
          {cooldown > 0 ? `Reenviar código em ${cooldown}s` : 'Reenviar código'}
        </Button>
        <Button
          type="submit"
          variant="cta"
          disabled={busy || !ready}
          endIcon={busy ? <CircularProgress size={14} color="inherit" /> : <ArrowRight />}
          sx={{ height: 44 }}
        >
          {busy ? 'Salvando' : 'Trocar senha'}
        </Button>
      </Box>
    </Box>
  );
}
