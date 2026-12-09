import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { homeForRole, useAuth } from '@/context/AuthContext';
import type { Role } from '@/shared/api/client';
import { LoadingBlock } from '@/shared/ui/States';

/**
 * UX guard only. Every permission is enforced again by the API — hiding a route here is never
 * the security boundary.
 */
export function RequireRole({ roles, superAdmin = false }: { roles: Role[]; superAdmin?: boolean }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingBlock label="Carregando sessão" fullHeight />;
  if (!user) return <Navigate to="/entrar" replace state={{ from: location.pathname }} />;
  // Temporary password: nothing else works on the server until it is changed.
  if (user.mustChangePassword) return <Navigate to="/trocar-senha" replace />;
  if (!roles.includes(user.role)) return <Navigate to={homeForRole(user.role)} replace />;
  // Gestão de IA: the superadmin only.
  if (superAdmin && !user.superAdmin) return <Navigate to={homeForRole(user.role)} replace />;
  return <Outlet />;
}
