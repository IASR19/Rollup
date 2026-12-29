import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/shared/api/client';

import { ChatOffNote, ChatSwitch } from './ChatSwitch';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@/shared/ui/Toast', () => ({ useToast: () => toast }));

describe('ChatSwitch', () => {
  const get = vi.spyOn(api, 'get');
  const patch = vi.spyOn(api, 'patch');
  beforeEach(() => {
    get.mockReset();
    patch.mockReset();
    toast.mockReset();
  });

  const renderSwitch = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ChatSwitch />
        <ChatOffNote />
      </QueryClientProvider>,
    );

  it('changes who has the chat only after saving, and says who is left out', async () => {
    let chatAudience = 'EVERYONE';
    get.mockImplementation((async () => ({ chatAudience })) as typeof api.get);
    patch.mockImplementation((async (_: string, body: { chatAudience: string }) => {
      chatAudience = body.chatAudience;
      return { chatAudience };
    }) as typeof api.patch);
    renderSwitch();
    const pick = async (from: string, to: string) => {
      fireEvent.click(await screen.findByRole('button', { name: `Acesso ao chat: ${from}` }));
      const dialog = within(screen.getByRole('dialog'));
      // Nothing to save until another option is picked.
      expect(dialog.getByRole('button', { name: 'Salvar' })).toBeDisabled();
      fireEvent.click(dialog.getByRole('radio', { name: new RegExp(`^${to}`) }));
      expect(patch).not.toHaveBeenCalled();
      fireEvent.click(dialog.getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(toast).toHaveBeenCalledWith(`Acesso ao chat: ${to}.`));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await pick('Todos', 'Só administradores');
    expect(patch).toHaveBeenCalledWith('/ai-admin/settings', { chatAudience: 'ADMINS' });
    expect(await screen.findByText(/liberado só para os administradores/)).toBeTruthy();
    patch.mockClear();
    await pick('Só administradores', 'Só superadmin');
    expect(patch).toHaveBeenCalledWith('/ai-admin/settings', { chatAudience: 'SUPERADMINS' });
    expect(await screen.findByText(/está desabilitado para executores e administradores/)).toBeTruthy();
  });

  it('says so when the state cannot be read, and tries again', async () => {
    get.mockRejectedValueOnce(new Error('x')).mockResolvedValue({ chatAudience: 'EVERYONE' });
    renderSwitch();
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('button', { name: 'Acesso ao chat: Todos' })).toBeTruthy();
  });
});
