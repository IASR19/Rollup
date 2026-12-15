import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { demoActivity } from '@/features/tour/demo';
import { api } from '@/shared/api/client';
import { ToastProvider } from '@/shared/ui/Toast';

import { MoveDialog } from './MoveDialog';
import type { ActivityCard } from './types';

const card = (over: Partial<ActivityCard> = {}): ActivityCard => ({
  ...demoActivity(),
  id: 'a1',
  state: 'SENT_TO_CLIENT',
  partner: { id: 'p1', name: 'Fulano' },
  nextStep: { id: 'a2', name: 'PPI', partner: null },
  ...over,
});

function renderDialog(c: ActivityCard, to: ActivityCard['state'] = 'CLIENT_APPROVED') {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MoveDialog card={c} to={to} onClose={() => undefined} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('MoveDialog: who does the next step', () => {
  const post = vi.spyOn(api, 'post');
  beforeEach(() => {
    post.mockReset().mockResolvedValue({ id: 'a1' });
    vi.spyOn(api, 'get').mockResolvedValue({ partners: [{ id: 'p2', name: 'Beltrano', active: true }] });
  });

  it('asks for the executor when the next step has none, or "associar depois"', async () => {
    renderDialog(card());
    expect(screen.getByText('Quem vai fazer PPI?')).toBeInTheDocument();
    expect(screen.getByText(/Fulano recebe um e-mail avisando que o cliente aprovou/)).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Mover' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/activities/a1/move', { to: 'CLIENT_APPROVED', expectedState: 'SENT_TO_CLIENT', nextPartnerId: undefined }));
  });

  it('sends the chosen executor', async () => {
    renderDialog(card());
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Beltrano' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mover' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/activities/a1/move', expect.objectContaining({ nextPartnerId: 'p2' })));
  });

  it('does not ask when someone has it, nor on other moves', () => {
    const { unmount } = renderDialog(card({ nextStep: { id: 'a2', name: 'PPI', partner: { id: 'p2', name: 'Beltrano' } } }));
    expect(screen.queryByText('Quem vai fazer PPI?')).toBeNull();
    expect(screen.getByText(/Beltrano também recebe um e-mail/)).toBeInTheDocument();
    unmount();
    renderDialog(card({ state: 'TODO' }), 'ON_HOLD');
    expect(screen.queryByText('Quem vai fazer PPI?')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mover' })).toBeEnabled();
  });
});
