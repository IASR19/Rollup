import { Box, Button, CircularProgress, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';

import { homeForRole, useAuth } from '@/context/AuthContext';
import { formatDate } from '@/lib/format';
import { PASSWORD_HINT, PASSWORD_RULE, PASSWORD_WEAK } from '@/lib/password';
import { api, ApiError, errorMessage } from '@/shared/api/client';
import { Note } from '@/shared/ui/Feedback';
import { fieldError, TextInput } from '@/shared/ui/Fields';
import { LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { AuthLayout } from './LoginPage';

interface SignupInfo {
  companyName: string | null;
  expiresAt: string;
}

/** Public sign-up through a shared link: each person creates their own executor account. */
export default function SignupPage() {
  const { token = '' } = useParams();
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', document: '', contactPhone: '', password: '', confirm: '' });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [key]: v }));

  const info = useQuery({
    queryKey: ['signup-link', token],
    queryFn: () => api.publicGet<SignupInfo>(`/auth/signup/${encodeURIComponent(token)}`),
    retry: false,
    staleTime: Infinity,
  });

  const weak = form.password.length > 0 && !PASSWORD_RULE.test(form.password);
  const mismatch = form.confirm.length > 0 && form.confirm !== form.password;
  const ready = form.name.trim() && form.email.trim() && form.password && form.confirm && !weak && !mismatch;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setError(null);
    setBusy(true);
    try {
      const user = await signup({
        token,
        name: form.name,
        email: form.email,
        password: form.password,
        document: form.document || undefined,
        contactPhone: form.contactPhone || undefined,
      });
      navigate(homeForRole(user.role), { replace: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const fe = error instanceof ApiError ? error.fieldErrors : undefined;

  return (
    <AuthLayout labelledBy="signup-title">
      {info.isPending ? (
        <LoadingBlock label="Verificando o link" />
      ) : info.isError ? (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Typography id="signup-title" variant="h1" component="h1" sx={{ fontSize: 28 }}>
            Link indisponível
          </Typography>
          <Note tone="yellow">{errorMessage(info.error)}</Note>
          <Button component={RouterLink} to="/entrar" variant="outline">
            Já tenho conta: entrar
          </Button>
        </Box>
      ) : (
        <Box component="form" noValidate onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
          <Box>
            <Typography id="signup-title" variant="h1" component="h1" sx={{ fontSize: 28 }}>
              Cadastro de executor
            </Typography>
            <Typography sx={{ mt: 1, color: tokens.muted, fontSize: 14, lineHeight: 1.6 }}>
              {info.data.companyName ? (
                <>
                  Você será cadastrado como executor da <strong>{info.data.companyName}</strong>.{' '}
                </>
              ) : null}
              Depois do cadastro, você vê só as atividades atribuídas a você. Link válido até {formatDate(info.data.expiresAt)}.
            </Typography>
          </Box>
          {error && !fe ? <Note tone="red">{errorMessage(error)}</Note> : null}
          <TextInput label="Nome completo" value={form.name} onValueChange={set('name')} error={fieldError(fe, 'name')} autoComplete="name" required autoFocus />
          <TextInput label="E-mail (será o seu login)" type="email" value={form.email} onValueChange={set('email')} error={fieldError(fe, 'email')} autoComplete="email" required />
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
            <TextInput
              label="CNPJ ou CPF (opcional)"
              value={form.document}
              onValueChange={set('document')}
              error={fieldError(fe, 'document')}
              inputProps={{ inputMode: 'numeric' }}
            />
            <TextInput label="Telefone (opcional)" value={form.contactPhone} onValueChange={set('contactPhone')} error={fieldError(fe, 'contactPhone')} autoComplete="tel" />
          </Box>
          <TextInput
            label="Senha"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onValueChange={set('password')}
            help={PASSWORD_HINT}
            error={weak ? PASSWORD_WEAK : fieldError(fe, 'password')}
            required
          />
          <TextInput
            label="Repita a senha"
            type="password"
            autoComplete="new-password"
            value={form.confirm}
            onValueChange={set('confirm')}
            error={mismatch ? 'As senhas não conferem.' : null}
            required
          />
          <Button
            type="submit"
            variant="cta"
            disabled={busy || !ready}
            endIcon={busy ? <CircularProgress size={14} color="inherit" /> : <ArrowRight />}
            sx={{ height: 44, mt: 0.5 }}
          >
            {busy ? 'Cadastrando' : 'Criar minha conta'}
          </Button>
          <Typography sx={{ fontSize: 13, color: tokens.muted, textAlign: 'center' }}>
            Já tem conta?{' '}
            <Box component={RouterLink} to="/entrar" sx={{ color: tokens.primary, fontWeight: 600 }}>
              Entrar
            </Box>
          </Typography>
        </Box>
      )}
    </AuthLayout>
  );
}
