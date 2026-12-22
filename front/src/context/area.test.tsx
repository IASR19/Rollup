import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ProjectsPage from '@/pages/admin/projects/ProjectsPage';
import type { SessionUser } from '@/shared/api/client';
import { ToastProvider } from '@/shared/ui/Toast';

import { areaOf } from './area';

const auth = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));

const project = {
  id: 'p1',
  name: 'Projeto de exemplo',
  nickname: 'Apelido',
  clientName: 'Cliente de exemplo',
  vendorName: null,
  startDate: null,
  endDate: null,
  confidential: false,
  active: true,
  dependencyTrigger: 'INTERNAL_APPROVAL',
  notes: null,
  createdAt: '2026-01-01T00:00:00Z',
  siteCount: 3,
};
vi.mock('@/shared/api/client', async (original) => ({
  ...(await original<typeof import('@/shared/api/client')>()),
  api: { get: vi.fn(async () => ({ items: [project] })) },
}));

const person = (role: SessionUser['role'], superAdmin = false): SessionUser => ({
  id: 'u1',
  name: 'Pessoa',
  email: 'pessoa@example.test',
  role,
  superAdmin,
  partner: null,
  mustChangePassword: false,
  tutorialSeen: true,
});

function renderProjects() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter>
          <ProjectsPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('area of each role', () => {
  it('the PMO reads the admin pages under /pmo and edits nothing', () => {
    expect(areaOf('ADMIN')).toEqual({ base: '/admin', seesAll: true, canEdit: true });
    expect(areaOf('PMO')).toEqual({ base: '/pmo', seesAll: true, canEdit: false });
    expect(areaOf('PARTNER')).toEqual({ base: '/parceiro', seesAll: false, canEdit: false });
  });
});

describe('ProjectsPage by role', () => {
  beforeEach(() => {
    auth.user = null;
  });

  it('the superadmin creates projects', async () => {
    auth.user = person('ADMIN', true);
    renderProjects();
    expect(await screen.findByText('Projeto de exemplo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Novo projeto' })).toBeInTheDocument();
  });

  it('another admin sees the list without "Novo projeto"', async () => {
    auth.user = person('ADMIN');
    renderProjects();
    expect(await screen.findByText('Projeto de exemplo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Novo projeto' })).toBeNull();
  });

  it('the PMO sees the same list without "Novo projeto"', async () => {
    auth.user = person('PMO');
    renderProjects();
    expect(await screen.findByText('Projeto de exemplo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Novo projeto' })).toBeNull();
  });
});
