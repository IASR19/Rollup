import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { RequireRole } from '@/components/RequireRole';
import { LoadingBlock } from '@/shared/ui/States';

// Pages are lazy-loaded: each area ships in its own chunk.
const LoginPage = lazy(() => import('@/pages/auth/LoginPage'));
const AccessPage = lazy(() => import('@/pages/auth/AccessPage'));
const ChangePasswordPage = lazy(() => import('@/pages/auth/ChangePasswordPage'));
const SignupPage = lazy(() => import('@/pages/auth/SignupPage'));
const AppShell = lazy(() => import('@/components/shells/AppShell'));
const AdminHomePage = lazy(() => import('@/pages/admin/AdminHomePage'));
const UsersPage = lazy(() => import('@/pages/admin/UsersPage'));
const PartnersPage = lazy(() => import('@/pages/admin/PartnersPage'));
const ProjectsPage = lazy(() => import('@/pages/admin/projects/ProjectsPage'));
const ProjectLayout = lazy(() => import('@/pages/admin/projects/ProjectLayout'));
const SitesTab = lazy(() => import('@/pages/admin/projects/SitesTab'));
const ImportTab = lazy(() => import('@/pages/admin/projects/ImportTab'));
const PmoImportTab = lazy(() => import('@/pages/admin/projects/PmoImportTab'));
const SettingsTab = lazy(() => import('@/pages/admin/projects/SettingsTab'));
const SitePage = lazy(() => import('@/pages/admin/projects/SitePage'));
const CatalogPage = lazy(() => import('@/pages/admin/CatalogPage'));
const BoardPage = lazy(() => import('@/pages/admin/BoardPage'));
const ActivityPage = lazy(() => import('@/pages/shared/ActivityPage'));
const FinancePage = lazy(() => import('@/pages/admin/FinancePage'));
const AiAdminPage = lazy(() => import('@/pages/admin/ai/AiAdminPage'));
const EmailControlPage = lazy(() => import('@/pages/admin/EmailControlPage'));
const ChatPage = lazy(() => import('@/pages/shared/ChatPage'));
const DocsPage = lazy(() => import('@/pages/shared/DocsPage'));
const PmoPage = lazy(() => import('@/pages/admin/PmoPage'));
const PartnerHomePage = lazy(() => import('@/pages/partner/PartnerHomePage'));
const PartnerDashboardPage = lazy(() => import('@/pages/partner/PartnerDashboardPage'));

/**
 * Route map. UX guards only — every permission is enforced again by the API.
 * /entrar · /acesso/:token (invitation / new password) · /cadastro/:token (shared executor sign-up)
 * /trocar-senha (temporary password) · /admin · /parceiro · /pmo · Rollup Bot: /admin/chat, /parceiro/chat
 */
export function App() {
  return (
    <Suspense fallback={<LoadingBlock fullHeight />}>
      <Routes>
        <Route path="entrar" element={<LoginPage />} />
        <Route path="acesso/:token" element={<AccessPage />} />
        <Route path="cadastro/:token" element={<SignupPage />} />
        <Route path="trocar-senha" element={<ChangePasswordPage />} />

        <Route element={<RequireRole roles={['ADMIN']} />}>
          <Route path="admin" element={<AppShell />}>
            <Route index element={<AdminHomePage />} />
            <Route path="usuarios" element={<UsersPage />} />
            <Route path="parceiros" element={<PartnersPage />} />
            <Route path="cadastros" element={<CatalogPage />} />
            <Route path="financeiro" element={<FinancePage />} />
            <Route element={<RequireRole roles={['ADMIN']} superAdmin />}>
              <Route path="ia" element={<AiAdminPage />} />
              <Route path="email" element={<EmailControlPage />} />
            </Route>
            <Route path="pmo" element={<PmoPage />} />
            <Route path="chat" element={<ChatPage />} />
            <Route path="docs" element={<DocsPage />} />
            <Route path="projetos" element={<ProjectsPage />} />
            <Route path="projetos/:projectId" element={<ProjectLayout />}>
              <Route index element={<SitesTab />} />
              <Route path="importar" element={<ImportTab />} />
              <Route path="pmo" element={<PmoImportTab />} />
              <Route path="configuracao" element={<SettingsTab />} />
            </Route>
            <Route path="sites/:siteId" element={<SitePage />} />
            <Route path="quadro" element={<BoardPage />} />
            <Route path="atividades/:activityId" element={<ActivityPage />} />
          </Route>
        </Route>

        <Route element={<RequireRole roles={['PARTNER']} />}>
          <Route path="parceiro" element={<AppShell />}>
            <Route index element={<PartnerHomePage />} />
            <Route path="painel" element={<PartnerDashboardPage />} />
            <Route path="chat" element={<ChatPage />} />
            <Route path="docs" element={<DocsPage />} />
            <Route path="atividades/:activityId" element={<ActivityPage />} />
          </Route>
        </Route>

        {/* The PMO reads the admin pages under /pmo: no Financeiro, no import tabs, no editing. */}
        <Route element={<RequireRole roles={['PMO']} />}>
          <Route path="pmo" element={<AppShell />}>
            <Route index element={<AdminHomePage />} />
            <Route path="usuarios" element={<UsersPage />} />
            <Route path="parceiros" element={<PartnersPage />} />
            <Route path="cadastros" element={<CatalogPage />} />
            <Route path="pmo" element={<PmoPage />} />
            <Route path="docs" element={<DocsPage />} />
            <Route path="projetos" element={<ProjectsPage />} />
            <Route path="projetos/:projectId" element={<ProjectLayout />}>
              <Route index element={<SitesTab />} />
              <Route path="configuracao" element={<SettingsTab />} />
            </Route>
            <Route path="sites/:siteId" element={<SitePage />} />
            <Route path="quadro" element={<BoardPage />} />
            <Route path="atividades/:activityId" element={<ActivityPage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/entrar" replace />} />
      </Routes>
    </Suspense>
  );
}
