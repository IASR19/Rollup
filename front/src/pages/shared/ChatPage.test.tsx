import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CHAT_UNREAD_POLL_MS } from '@/features/chat/queries';
import { api, ApiError } from '@/shared/api/client';

import ChatPage from './ChatPage';

vi.mock('@/shared/ui/Toast', () => ({ useToast: () => vi.fn() }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const OFF = 'Chat desabilitado no momento';
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('closes when the chat is turned off and comes back by itself when it is on again', async () => {
  let on = true;
  vi.spyOn(api, 'get').mockImplementation((async (url: string) => {
    if (url === '/chat/unread') return { count: 0, enabled: on };
    if (!on) throw new ApiError({ statusCode: 403, errorCode: 'CHAT_DISABLED', message: 'desabilitado' });
    return { projects: [], selectedProjectId: null };
  }) as typeof api.get);
  const page = () => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ChatPage />
    </QueryClientProvider>
  );
  const first = render(page());
  await advance(50);
  expect(screen.getByText('Ainda não há premissas cadastradas')).toBeTruthy();
  on = false;
  await advance(CHAT_UNREAD_POLL_MS);
  expect(screen.getByText(OFF)).toBeTruthy();
  first.unmount();

  // Opened while it was off: the projects were refused too.
  render(page());
  await advance(50);
  expect(screen.getByText(OFF)).toBeTruthy();
  on = true;
  await advance(CHAT_UNREAD_POLL_MS + 50);
  expect(screen.queryByText(OFF)).toBeNull();
  expect(screen.getByText('Ainda não há premissas cadastradas')).toBeTruthy();
});
