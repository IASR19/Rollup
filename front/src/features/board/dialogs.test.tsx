import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MoveDialog } from '@/features/activities/MoveDialog';
import { OpenPendencyDialog, ResolvePendencyDialog } from '@/features/activities/PendencyDialogs';
import { demoActivity } from '@/features/tour/demo';
import { api } from '@/shared/api/client';
import { ToastProvider } from '@/shared/ui/Toast';

import { BoardConfigDialog } from './BoardConfigDialog';
import type { BoardConfig } from './types';

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me', name: 'Eu', role: 'ADMIN', superAdmin: true } }) }));

const show = (node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>{node}</ToastProvider>
    </QueryClientProvider>,
  );
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = async (label: string, option: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};
const close = () => undefined;

const CONFIG: BoardConfig = {
  order: ['TODO', 'APPROVED', 'c1'],
  columns: [
    {
      id: 'c1',
      title: 'Aguardar para envio',
      baseState: 'APPROVED',
      put: { roles: ['ADMIN'], userIds: [] },
      view: { roles: [], userIds: [] },
      take: { roles: ['ADMIN'], userIds: [] },
      requires: [],
      fields: [],
      cards: 2,
    },
  ],
};

describe('board dialogs', { timeout: 20000 }, () => {
  const post = vi.spyOn(api, 'post');
  const put = vi.spyOn(api, 'put');
  beforeEach(() => {
    post.mockReset().mockResolvedValue({ ...demoActivity(), id: 'a1' });
    put.mockReset().mockResolvedValue(CONFIG);
    vi.spyOn(api, 'get').mockImplementation((url: string) => Promise.resolve(url === '/users' ? { items: [{ id: 'u2', name: 'Beltrano', active: true }] } : CONFIG) as never);
  });

  it('opening a pendency asks what it is, when, to whom and who solves it', async () => {
    show(<OpenPendencyDialog card={{ ...demoActivity(), id: 'a1' }} onClose={close} />);
    const confirm = screen.getByRole('button', { name: 'Colocar em Pendência' });
    type('Qual é a pendência?', 'Falta o acesso');
    type('Quando foi levantada?', '2026-12-10');
    expect(confirm).toBeDisabled();
    type('Para quem foi reportada?', 'Fulano');
    expect(confirm).toBeDisabled();
    await choose('Quem precisa resolver?', 'Cliente');
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/activities/a1/pendency', {
        expectedState: 'TODO',
        title: 'Falta o acesso',
        description: null,
        raisedOn: '2026-12-10',
        reportedTo: 'Fulano',
        owner: 'CLIENT',
      }),
    );
  });

  it('solving it asks who, when and how, and tells the new deadline', async () => {
    const pendency = { title: 'Falta o acesso', since: '2026-12-10T12:00:00Z', returnsTo: 'IN_PROGRESS' as const, dueDateIfSolvedToday: '2026-12-24' };
    show(<ResolvePendencyDialog card={{ ...demoActivity(), id: 'a1', dueDate: '2026-12-17', pendency }} onClose={close} />);
    expect(screen.getByText(/O prazo passa de 17\/12\/2026 para 24\/12\/2026/)).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Resolver e voltar' });
    type('Quem resolveu?', 'Beltrano');
    type('Quando foi resolvida?', '2026-12-16');
    expect(confirm).toBeDisabled();
    type('Como foi resolvida?', 'Acesso liberado');
    fireEvent.click(confirm);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/activities/a1/pendency/resolve', { solvedBy: 'Beltrano', solvedOn: '2026-12-16', resolution: 'Acesso liberado' }));
  });

  it('moving straight into a created column sends what it asks for', async () => {
    const column = {
      key: 'c1',
      custom: true,
      title: 'Aguardar para envio',
      baseState: 'APPROVED' as const,
      canPut: true,
      canTake: true,
      requires: [],
      fields: [{ id: 'f1', label: 'Enviar em', type: 'DATE' as const, required: true, options: [] }],
    };
    show(<MoveDialog card={{ ...demoActivity(), id: 'a1' }} to="APPROVED" column={column} onClose={close} />);
    const confirm = screen.getByRole('button', { name: 'Mover' });
    expect(confirm).toBeDisabled();
    type('Enviar em', '2026-12-22');
    fireEvent.click(confirm);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/activities/a1/move', expect.objectContaining({ to: 'APPROVED', columnId: 'c1', values: { f1: '2026-12-22' } })));
  });

  it('reorders with the arrows and creates a column only the superadmin uses', async () => {
    post.mockResolvedValue(CONFIG);
    show(<BoardConfigDialog project={{ id: 'p1', name: 'Projeto' }} projects={[{ id: 'p1', name: 'Projeto' }]} onClose={close} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Subir Aguardar para envio' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/projects/p1/board/order', { keys: ['TODO', 'c1', 'APPROVED'] }));

    fireEvent.click(screen.getByRole('button', { name: 'Nova coluna' }));
    const create = await screen.findByRole('button', { name: 'Criar coluna' });
    expect(create).toBeDisabled();
    type('Título', 'Com o jurídico');
    for (const b of screen.getAllByRole('button', { name: 'Somente eu' })) fireEvent.click(b);
    fireEvent.click(create);
    const mine = { roles: [], userIds: ['me'] };
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/projects/p1/board/columns', {
        title: 'Com o jurídico',
        baseState: 'APPROVED',
        put: mine,
        view: mine,
        take: mine,
        requires: [],
        fields: [],
      }),
    );
  });
});
