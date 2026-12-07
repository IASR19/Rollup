import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { RequireRole } from '@/components/RequireRole';
import { LoadingBlock } from '@/shared/ui/States';

// Pages are lazy-loaded: each area ships in its own chunk.
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));
const AccessPage = lazy(() => import('@/pages/auth/AccessPage'));
const AppShell = lazy(() => import('@/components/shells/AppShell'));
const AdminHomePage = lazy(() => import('@/pages/admin/AdminHomePage'));
const UsersPage = lazy(() => import('@/pages/admin/UsersPage'));
const PartnersPage = lazy(() => import('@/pages/admin/PartnersPage'));
const PartnerHomePage = lazy(() => import('@/pages/partner/PartnerHomePage'));
const PmoHomePage = lazy(() => import('@/pages/pmo/PmoHomePage'));

/**
 * Route map. UX guards only — every permission is enforced again by the API.
 * /entrar · /acesso/:token (invitation / new password) · /admin · /parceiro · /pmo
 */
export function App() {
  return (
    <Suspense fallback={<LoadingBlock fullHeight />}>
      <Routes>
        <Route path="entrar" element={<LoginPage />} />
        <Route path="acesso/:token" element={<AccessPage />} />

        <Route element={<RequireRole roles={['ADMIN']} />}>
          <Route path="admin" element={<AppShell />}>
            <Route index element={<AdminHomePage />} />
            <Route path="usuarios" element={<UsersPage />} />
            <Route path="parceiros" element={<PartnersPage />} />
          </Route>
        </Route>

        <Route element={<RequireRole roles={['PARTNER']} />}>
          <Route path="parceiro" element={<AppShell />}>
            <Route index element={<PartnerHomePage />} />
          </Route>
        </Route>

        <Route element={<RequireRole roles={['PMO']} />}>
          <Route path="pmo" element={<AppShell />}>
            <Route index element={<PmoHomePage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/entrar" replace />} />
      </Routes>
    </Suspense>
  );
}
