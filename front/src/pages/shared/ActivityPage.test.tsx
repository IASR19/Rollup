import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ActivityDetail } from '@/features/activities/types';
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

const data = vi.hoisted(() => ({ detail: null as unknown, review: null as unknown }));
vi.mock('@/shared/api/client', async (original) => ({
  ...(await original<typeof import('@/shared/api/client')>()),
  api: {
    get: vi.fn(async (url: string) => {
      if (url === '/activities/a1') return data.detail;
      if (url === '/activities/a1/ai-review') return data.review;
      return { items: [] };
    }),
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

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
