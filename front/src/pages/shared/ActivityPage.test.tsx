import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { activityKeys } from '@/features/activities/queries';
import type { ActivityDetail, TaskComment } from '@/features/activities/types';
import type { AiReviewView } from '@/features/ai-review/types';
import type { SessionUser } from '@/shared/api/client';
import { ToastProvider } from '@/shared/ui/Toast';

import ActivityPage from './ActivityPage';

// Generous waits: the page mounts MUI and React Query; a loaded machine is slower than 1 s.
const WAIT = { timeout: 5000 };

const executor: SessionUser = {
  id: 'u1',
  name: 'Executor',
  email: 'executor@example.test',
  role: 'PARTNER',
  superAdmin: false,
  partner: { id: 'p1', name: 'Parceiro' },
  mustChangePassword: false,
  tutorialSeen: true,
};
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: executor }) }));

const data = vi.hoisted(() => ({ detail: null as unknown, review: null as unknown, comments: [] as unknown[], commentsRead: null as null | (() => Promise<unknown>) }));
const post = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', async (original) => ({
  ...(await original<typeof import('@/shared/api/client')>()),
  api: {
    get: vi.fn(async (url: string) => {
      if (url === '/activities/a1') return data.detail;
      if (url === '/activities/a1/ai-review') return data.review;
      if (url === '/activities/a1/comments') {
        if (data.commentsRead) return data.commentsRead();
        return { items: data.comments };
      }
      return { items: [] };
    }),
    post,
  },
}));

function detail(aiReview: ActivityDetail['aiReview']): ActivityDetail {
  return {
    id: 'a1',
    site: { id: 's1', siteCode: 'UTU001', clientCode: 'C-1', name: null, uf: 'SP', city: null, kind: null, coverage: null, scope: null, scopeDetail: null, towerOwner: null },
    project: { id: 'pr1', name: 'Apelido', confidential: false },
    projectDeliverableId: 'pd1',
    deliverable: { typeId: 't1', code: 'PRE-SOLUCAO', name: 'Pré-Solução' },
    state: 'IN_PROGRESS',
    stateLabel: 'Em execução',
    revision: 0,
    reworkSource: null,
    partner: { id: 'p1', name: 'Parceiro' },
    plannedDate: null,
    replannedDate: null,
    slaDueDate: null,
    dueDate: null,
    forecastDate: null,
    actualDate: null,
    availableAt: null,
    startedAt: null,
    lastDeliveredAt: null,
    overdue: false,
    packageReady: true,
    hasSubmission: true,
    blockedBy: null,
    awaitsClient: false,
    nextSteps: [],
    deliveryReleased: true,
    deliveryReleasedAt: null,
    deliveryReleaseSource: null,
    // The API lists DELIVER while the AI pre-review is pending (and refuses it).
    actions: ['DELIVER'],
    moves: [],
    column: null,
    columnLocked: false,
    columnTargets: [],
    columnOptions: [],
    pendency: null,
    pendencies: [],
    canOpenPendency: false,
    canResolvePendency: false,
    pipeline: [],
    submissions: [],
    inputPackage: [],
    previousFiles: [],
    rejectionCategories: [],
    checklist: [],
    allowedExtensions: ['xlsm'],
    attachmentFields: [],
    history: [],
    aiReview,
  };
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
function renderPage(client = newClient()) {
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/parceiro/atividades/a1']}>
          <Routes>
            <Route path="/parceiro/atividades/:activityId" element={<ActivityPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function deliverTooltip() {
  const button = await screen.findByRole('button', { name: 'Entregar' }, WAIT);
  expect(button).toBeDisabled();
  fireEvent.mouseOver(button.parentElement!);
  return (await screen.findByRole('tooltip', {}, WAIT)).textContent;
}

describe('ActivityPage — "Entregar" while the AI pre-review is pending', { timeout: 15000 }, () => {
  beforeEach(() => {
    data.review = { required: true, status: null, eligibleFileName: 'UTU001_PRE-SOLUCAO_REV00.xlsm' } satisfies AiReviewView;
  });

  it('is shown disabled with the explanation before the review is requested', async () => {
    data.detail = detail({ required: true, status: null, errorCode: null });
    renderPage();
    expect(await deliverTooltip()).toBe('Antes de entregar, peça a pré-revisão da IA e aguarde o resultado.');
  });

  it('an unreadable file: tells the executor to upload another file and ask again', async () => {
    data.detail = detail({ required: true, status: 'FAILED', errorCode: 'FILE_UNREADABLE' });
    data.review = { required: true, status: 'FAILED', errorCode: 'FILE_UNREADABLE', eligibleFileName: null } satisfies AiReviewView;
    renderPage();
    expect(await deliverTooltip()).toBe('A pré-revisão da IA não conseguiu ler o arquivo. Envie outro arquivo e peça a pré-revisão de novo.');
  });

  it('is enabled once the review is done', async () => {
    data.detail = detail({ required: true, status: 'DONE', errorCode: null });
    data.review = { required: true, status: 'DONE', eligibleFileName: null, findings: [] } satisfies AiReviewView;
    renderPage();
    expect(await screen.findByRole('button', { name: 'Entregar' }, WAIT)).toBeEnabled();
  });
});

describe('ActivityPage — delivery note and comments', { timeout: 15000 }, () => {
  const earlier: TaskComment = {
    id: 'c1',
    kind: 'COMMENT',
    text: 'Dito na Pré-Solução',
    revision: 0,
    createdAt: '2026-12-29T12:00:00Z',
    step: { id: 'a0', name: 'Pré-Solução' },
    author: 'Equipe Rollup',
    company: null,
    mine: false,
  };

  beforeEach(() => {
    post.mockReset();
    data.comments = [];
    data.commentsRead = null;
    data.review = { required: false, status: null, eligibleFileName: null } satisfies AiReviewView;
    data.detail = detail({ required: false, status: null, errorCode: null });
  });

  const deliver = async (note?: string) => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Entregar' }, WAIT));
    const field = await screen.findByLabelText(/Quer fazer alguma observação/, {}, WAIT);
    if (note !== undefined) fireEvent.change(field, { target: { value: note } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Entregar' }).at(-1)!);
    await waitFor(() => expect(post).toHaveBeenCalled(), WAIT);
    return post.mock.calls[0];
  };

  it('asks for a note when delivering and sends it along', async () => {
    post.mockResolvedValue({ activity: data.detail });
    expect(await deliver(' Planta ajustada ')).toEqual(['/activities/a1/transitions', expect.objectContaining({ action: 'DELIVER', note: 'Planta ajustada' })]);
  });

  it('delivers without one', async () => {
    post.mockResolvedValue({ activity: data.detail });
    expect((await deliver())[1]).not.toHaveProperty('note');
  });

  it('starts from the note left with the AI pre-review request', async () => {
    data.detail = detail({ required: true, status: 'DONE', errorCode: null, deliveryNote: 'Falta a foto' });
    post.mockResolvedValue({ activity: data.detail });
    expect((await deliver())[1]).toMatchObject({ note: 'Falta a foto' });
  });

  it('the pre-review request asks for the note too: it may deliver by itself', async () => {
    data.detail = detail({ required: true, status: null, errorCode: null });
    data.review = { required: true, status: null, eligibleFileName: 'a.xlsm' } satisfies AiReviewView;
    post.mockResolvedValue(data.review);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir pré-revisão da IA' }, WAIT));
    fireEvent.change(await screen.findByLabelText(/Quer fazer alguma observação/, {}, WAIT), { target: { value: 'Falta a foto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pedir pré-revisão' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/activities/a1/ai-review', { note: 'Falta a foto' }), WAIT);
  });

  it('shows the discussion with the step each message came from, and adds to it', async () => {
    data.comments = [earlier];
    post.mockResolvedValue({ items: [earlier, { ...earlier, id: 'c2', text: 'Minha resposta', mine: true, author: 'Executor', step: { id: 'a1', name: 'PPI' } }] });
    renderPage();
    expect(await screen.findByText('Dito na Pré-Solução', {}, WAIT)).toBeInTheDocument();
    const field = screen.getByLabelText('Novo comentário');
    fireEvent.change(field, { target: { value: 'Minha resposta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comentar' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/activities/a1/comments', { text: 'Minha resposta' }), WAIT);
    expect(await screen.findByText('PPI', {}, WAIT)).toBeInTheDocument();
    await waitFor(() => expect(field).toHaveValue(''), WAIT);
  });

  it('keeps the conversation on screen when a refresh fails', async () => {
    data.comments = [earlier];
    const client = newClient();
    renderPage(client);
    await screen.findByText('Dito na Pré-Solução', {}, WAIT);
    data.commentsRead = () => Promise.reject(new Error('offline'));
    await act(() => client.invalidateQueries({ queryKey: activityKeys.comments('a1') }));
    expect(client.getQueryState(activityKeys.comments('a1'))?.status).toBe('error');
    expect(screen.getByText('Dito na Pré-Solução')).toBeInTheDocument();
  });

  it('a read that started before the comment does not take it off the screen', async () => {
    data.comments = [earlier];
    const client = newClient();
    renderPage(client);
    await screen.findByText('Dito na Pré-Solução', {}, WAIT);
    let answer: (v: unknown) => void = () => undefined;
    data.commentsRead = () => new Promise((r) => (answer = r));
    act(() => void client.invalidateQueries({ queryKey: activityKeys.comments('a1') }));
    post.mockResolvedValue({ items: [earlier, { ...earlier, id: 'c2', text: 'Minha resposta' }] });
    fireEvent.change(screen.getByLabelText('Novo comentário'), { target: { value: 'Minha resposta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comentar' }));
    await waitFor(() => expect(screen.getByLabelText('Novo comentário')).toHaveValue(''), WAIT);
    await act(async () => answer({ items: [earlier] }));
    expect(screen.getByText('Minha resposta')).toBeInTheDocument();
  });

  it('follows new messages only when the list is at its end', async () => {
    data.comments = [earlier];
    const client = newClient();
    renderPage(client);
    await screen.findByText('Dito na Pré-Solução', {}, WAIT);
    const list = screen.getByRole('list', { name: 'Comentários da tarefa' });
    Object.defineProperties(list, { scrollHeight: { value: 1000 }, clientHeight: { value: 400 } });
    const arrive = (n: number) =>
      act(async () => {
        client.setQueryData(activityKeys.comments('a1'), { items: Array.from({ length: n }, (_, i) => ({ ...earlier, id: `m${i}`, text: `Mensagem ${i}` })) });
      });
    list.scrollTop = 100;
    fireEvent.scroll(list);
    await arrive(2);
    await screen.findByText('Mensagem 1', {}, WAIT);
    expect(list.scrollTop).toBe(100);
    list.scrollTop = 600;
    fireEvent.scroll(list);
    await arrive(3);
    await screen.findByText('Mensagem 2', {}, WAIT);
    expect(list.scrollTop).toBe(1000);
  });
});
