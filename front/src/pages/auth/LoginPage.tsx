import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { ArrowRight } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';

import { BrandPanel } from '@/components/brand/BrandPanel';
import { homeForRole, useAuth } from '@/context/AuthContext';
import { errorMessage } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { CheckLine, TextInput } from '@/shared/ui/Fields';
import { tokens } from '@/theme/tokens';

export function AuthLayout({ children, labelledBy }: { children: React.ReactNode; labelledBy: string }) {
  return (
    <Box
      sx={(t) => ({
        minHeight: '100vh',
        display: 'grid',
        gridTemplateColumns: 'minmax(380px, 44%) 1fr',
        background: tokens.white,
        [t.breakpoints.down('md')]: {
          display: 'flex',
          flexDirection: 'column',
        },
      })}
    >
      <BrandPanel />
      <Box
        component="main"
        aria-labelledby={labelledBy}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          p: { xs: '32px 20px 48px', md: 6 },
        }}
      >
        <Box sx={{ width: '100%', maxWidth: 400 }}>{children}</Box>
      </Box>
    </Box>
  );
}

/** Login. Each role lands on its own home. */
export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to={homeForRole(user.role)} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const logged = await login(email.trim(), password, remember);
      const from = (location.state as { from?: string } | null)?.from;
      const home = homeForRole(logged.role);
      navigate(from && from.startsWith(home) ? from : home, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout labelledBy="login-title">
      <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box>
          <Typography id="login-title" variant="h1" component="h1" sx={{ fontSize: 30 }}>
            Entrar
          </Typography>
          <Typography sx={{ mt: 1, color: tokens.muted, fontSize: 14 }}>Use o e-mail cadastrado pelo administrador.</Typography>
        </Box>
        {error ? (
          <Note tone="red">{error}</Note>
        ) : (location.state as { notice?: string } | null)?.notice ? (
          <Note tone="green">{(location.state as { notice: string }).notice}</Note>
        ) : null}
        <TextInput label="E-mail" type="email" autoComplete="username" value={email} onValueChange={setEmail} required autoFocus />
        <TextInput label="Senha" type="password" autoComplete="current-password" value={password} onValueChange={setPassword} required />
        <CheckLine checked={remember} onChange={setRemember}>
          Manter conectado neste dispositivo
        </CheckLine>
        <Button
          type="submit"
          variant="cta"
          disabled={busy || !email || !password}
          endIcon={busy ? <CircularProgress size={14} color="inherit" /> : <ArrowRight />}
          sx={{ height: 44 }}
        >
          {busy ? 'Entrando' : 'Entrar'}
        </Button>
        <Typography
          sx={{
            fontSize: 13,
            color: tokens.muted,
            lineHeight: 1.6,
            borderTop: `1px solid ${tokens.line}`,
            pt: 2.5,
          }}
        >
          Primeiro acesso? Abra o link que chegou no seu e-mail para criar a senha. Esqueceu a senha? Peça um novo link de acesso ao administrador.
        </Typography>
      </Box>
    </AuthLayout>
  );
}
