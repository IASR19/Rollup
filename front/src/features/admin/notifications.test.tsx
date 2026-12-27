import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/shared/api/client';

import { NotificationSwitch, notificationSummary } from './NotificationSwitch';
import { SendWeeklyReportDialog } from './SendWeeklyReportDialog';
import type { UserRow } from './types';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@/shared/ui/Toast', () => ({ useToast: () => toast }));

const all = { deliveries: true, dailyReport: true, weeklyReport: true };
const none = { deliveries: false, dailyReport: false, weeklyReport: false };
const user = (over: Partial<UserRow>) => ({ id: 'u1', name: 'Ana', role: 'ADMIN', active: true, notifications: all, ...over }) as UserRow;
const show = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('admin notifications', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('sums up what is on', () => {
    expect(notificationSummary(all)).toBe('Todas');
    expect(notificationSummary(none)).toBe('Desligadas');
    expect(notificationSummary({ ...none, deliveries: true, weeklyReport: true })).toBe('Entregas, Semanal');
  });

  it('the switch turns everything off at once', async () => {
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({} as never);
    show(<NotificationSwitch user={user({})} />);
    fireEvent.click(screen.getByLabelText('Notificações de Ana'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Notificações de Ana desligadas.'));
    expect(patch).toHaveBeenCalledWith('/users/u1', { notifyDeliveries: false, notifyDailyReport: false, notifyWeeklyReport: false });
  });

  it('sends only after confirming, names who receives and who the e-mail missed', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      recipients: [
        { id: 'u1', name: 'Ana', emailSent: true },
        { id: 'u2', name: 'Beto', emailSent: false },
      ],
    } as never);
    show(<SendWeeklyReportDialog users={[user({}), user({ id: 'u2', name: 'Beto' }), user({ id: 'u3', name: 'Caio', notifications: none })]} onClose={() => {}} />);
    expect(screen.getByText('Recebem: Ana, Beto.')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Enviar agora' }));
    expect(await screen.findByText(/E-mail enviado para: Ana\./)).toBeTruthy();
    expect(screen.getByText(/não saiu para: Beto\./)).toBeTruthy();
  });
});
