import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';

import { homeForRole, useAuth } from '@/context/AuthContext';
import { api, errorMessage } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { TextInput } from '@/shared/ui/Fields';
import { LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { AuthLayout } from './LoginPage';

interface AccessInfo {
  name: string;
  email: string;
  purpose: 'INVITE' | 'RESET';
}

export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

/** Access link page: first access (invitation) or a new password issued by the admin. */
export default function AccessPage() {
  const { token = '' } = useParams();
  const { acceptAccess } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const info = useQuery({
    queryKey: ['access-link', token],
    queryFn: () => api.publicGet<AccessInfo>(`/auth/access/${encodeURIComponent(token)}`),
    retry: false,
    staleTime: Infinity,
  });

  const weak = password.length > 0 && !PASSWORD_RULE.test(password);
  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (weak || mismatch || !password) return;
    setError(null);
    setBusy(true);
    try {
      const user = await acceptAccess(token, password);
      navigate(homeForRole(user.role), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthLayout labelledBy="access-title">
      {info.isPending ? (
        <LoadingBlock label="Verificando o link" />
      ) : info.isError ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Typography id="access-title" variant="h1" component="h1" sx={{ fontSize: 28 }}>
            Link indisponível
          </Typography>
          <Note tone="yellow">{errorMessage(info.error)}</Note>
          <Button component={RouterLink} to="/entrar" variant="outline">
            Ir para o login
          </Button>
        </Box>
      ) : (
        <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Box>
            <Typography id="access-title" variant="h1" component="h1" sx={{ fontSize: 28 }}>
              {info.data.purpose === 'INVITE' ? 'Crie sua senha' : 'Defina uma nova senha'}
            </Typography>
            <Typography sx={{ mt: 1, color: tokens.muted, fontSize: 14, lineHeight: 1.6 }}>
              {info.data.name}, sua conta é <strong>{info.data.email}</strong>. Depois de salvar, você já entra na plataforma.
            </Typography>
          </Box>
          {error && <Note tone="red">{error}</Note>}
          <TextInput
            label="Nova senha"
            type="password"
            autoComplete="new-password"
            value={password}
            onValueChange={setPassword}
            help="Mínimo de 8 caracteres, com letras e números."
            error={weak ? 'A senha precisa de ao menos 8 caracteres, com letras e números.' : null}
            required
            autoFocus
          />
          <TextInput
            label="Repita a senha"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onValueChange={setConfirm}
            error={mismatch ? 'As senhas não conferem.' : null}
            required
          />
          <Button
            type="submit"
            variant="cta"
            disabled={busy || !password || !confirm || weak || mismatch}
            endIcon={busy ? <CircularProgress size={14} color="inherit" /> : <ArrowRight />}
            sx={{ height: 44 }}
          >
            {busy ? 'Salvando' : 'Salvar senha e entrar'}
          </Button>
        </Box>
      )}
    </AuthLayout>
  );
}
