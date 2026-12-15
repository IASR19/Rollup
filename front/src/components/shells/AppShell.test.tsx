import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api, type SessionUser } from '@/shared/api/client';

import { SideNav } from './AppShell';

const auth = vi.hoisted(() => ({ user: null as SessionUser | null, logout: vi.fn() }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/context/ThemeModeContext', () => ({ useThemeMode: () => ({ mode: 'light', toggle: vi.fn() }) }));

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

describe('SideNav: chat turned off in Gestão de IA', () => {
  const get = vi.spyOn(api, 'get');
  beforeEach(() => get.mockReset());

  function renderNav(user: SessionUser, enabled: boolean) {
    auth.user = user;
    get.mockResolvedValue({ count: 0, enabled });
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <SideNav />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return client;
  }
  const answered = (client: QueryClient) => waitFor(() => expect(client.getQueryData(['chat', 'unread'])).toBeDefined());
  const chat = () => screen.queryByRole('link', { name: 'Chat com IA' });

  it.each([person('PARTNER'), person('ADMIN')])('hides the item from $role and shows it when on', async (user) => {
    const client = renderNav(user, false);
    await answered(client);
    expect(chat()).toBeNull();
    client.setQueryData(['chat', 'unread'], { count: 0, enabled: true });
    expect(await screen.findByRole('link', { name: 'Chat com IA' })).toBeTruthy();
  });

  it('keeps it for the superadmin, also while the answer does not come', () => {
    renderNav(person('ADMIN', true), true);
    expect(chat()).not.toBeNull();
  });
});
