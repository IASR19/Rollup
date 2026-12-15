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

  it('turns the chat off only after confirming, then offers to turn it on', async () => {
    let chatEnabled = true;
    get.mockImplementation((async () => ({ chatEnabled })) as typeof api.get);
    patch.mockImplementation((async (_: string, body: { chatEnabled: boolean }) => {
      chatEnabled = body.chatEnabled;
      return { chatEnabled };
    }) as typeof api.patch);
    renderSwitch();
    fireEvent.click(await screen.findByRole('button', { name: 'Desabilitar chat' }));
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Desabilitar chat' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Chat desabilitado.'));
    expect(patch).toHaveBeenCalledWith('/ai-admin/settings', { chatEnabled: false });
    expect(await screen.findByRole('button', { name: 'Habilitar chat' })).toBeTruthy();
    expect(screen.getByText(/está desabilitado para executores e administradores/)).toBeTruthy();
  });

  it('says so when the state cannot be read, and tries again', async () => {
    get.mockRejectedValueOnce(new Error('x')).mockResolvedValue({ chatEnabled: true });
    renderSwitch();
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('button', { name: 'Desabilitar chat' })).toBeTruthy();
  });
});
