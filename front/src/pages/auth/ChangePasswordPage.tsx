import { Box, Button, Typography } from '@mui/material';
import { Navigate, useNavigate } from 'react-router-dom';

import { homeForRole, useAuth } from '@/context/AuthContext';
import { ChangePasswordForm } from '@/features/account/ChangePasswordForm';
import { LoadingBlock } from '@/shared/ui/States';
import { tokens } from '@/theme/tokens';

import { AuthLayout } from './LoginPage';

/**
 * First access with a temporary password: the person defines their own before anything else (the
 * API refuses every other route until then).
 */
export default function ChangePasswordPage() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  if (loading) return <LoadingBlock label="Carregando sessão" fullHeight />;
  if (!user) return <Navigate to="/entrar" replace />;
  if (!user.mustChangePassword) return <Navigate to={homeForRole(user.role)} replace />;

  return (
    <AuthLayout labelledBy="change-title">
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
        <Box>
          <Typography id="change-title" variant="h1" component="h1" sx={{ fontSize: 28 }}>
            Crie a sua senha
          </Typography>
          <Typography sx={{ mt: 1, color: tokens.muted, fontSize: 14, lineHeight: 1.6 }}>
            {user.name.split(' ')[0]}, você entrou com uma senha provisória. Escolha uma senha só sua para continuar.
          </Typography>
        </Box>
        <ChangePasswordForm
          temporary
          submitLabel="Salvar e continuar"
          onDone={(u) => navigate(homeForRole(u.role), { replace: true })}
          extraActions={
            <Button
              variant="outline"
              sx={{ height: 44 }}
              onClick={async () => {
                await logout();
                navigate('/entrar', { replace: true });
              }}
            >
              Sair
            </Button>
          }
        />
      </Box>
    </AuthLayout>
  );
}
