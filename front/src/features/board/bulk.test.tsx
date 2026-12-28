import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ActivityCard, ChecklistItem } from '@/features/activities/types';
import { TransitionDialog } from '@/features/activities/TransitionDialog';
import type { DependencyTrigger } from '@/features/projects/types';
import { demoActivity } from '@/features/tour/demo';
import BoardPage from '@/pages/admin/BoardPage';
import { api, ApiError } from '@/shared/api/client';
import { ToastProvider } from '@/shared/ui/Toast';

import { BulkDecisionDialog } from './BulkDecisionDialog';
import { type Decision, selectionKind } from './decide';

vi.mock('@/context/area', () => ({ useArea: () => ({ base: '/admin', canEdit: true }) }));

const card = (id: string, over: Partial<ActivityCard> = {}): ActivityCard => {
  const demo = demoActivity();
  return {
    ...demo,
    id,
    site: { ...demo.site, siteCode: id.toUpperCase() },
    deliverable: { ...demo.deliverable, name: 'Pré-Solução' },
    state: 'SENT_TO_CLIENT',
    moves: ['CLIENT_APPROVED'],
    actions: ['CLIENT_APPROVE', 'CLIENT_RETURN'],
    partner: { id: 'p1', name: 'Fulano' },
    nextSteps: [],
    column: null,
    ...over,
  };
};
const inReview = (id: string, over: Partial<ActivityCard> = {}) =>
  card(id, { state: 'IN_REVIEW', moves: ['APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED'], actions: ['APPROVE', 'REJECT'], ...over });
const step = (id: string, name = 'PPI') => ({ id, name, partner: null });

const post = vi.spyOn(api, 'post');
const get = vi.spyOn(api, 'get');
const partners = [
  { id: 'p2', name: 'Beltrano', active: true },
  { id: 'p3', name: 'Sicrano', active: true },
];
beforeEach(() => {
  post.mockReset().mockResolvedValue({});
  get.mockReset().mockResolvedValue({ partners });
});

const wrap = (ui: React.ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/admin/quadro?projectId=pr1']}>
        <ToastProvider>{ui}</ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

function open(decision: Decision, cards: ActivityCard[], trigger: DependencyTrigger = 'CLIENT_APPROVAL', checklist: ChecklistItem[] = []) {
  const onDone = vi.fn();
  const onClose = vi.fn();
  wrap(
    <BulkDecisionDialog
      trigger={trigger}
      decision={decision}
      cards={cards}
      categories={[{ id: 'c1', name: 'Erro de projeto' }]}
      checklistOf={() => checklist}
      onDone={onDone}
      onClose={onClose}
    />,
  );
  return { onDone, onClose };
}
const caseOf = (code: string) => within(screen.getByRole('group', { name: `${code} · Pré-Solução` }));
async function choose(box: HTMLElement, option: string) {
  fireEvent.mouseDown(box);
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

describe('selectionKind', () => {
  it('open work is assigned; deliveries and sent documents are decided; the rest is not selected', () => {
    expect(selectionKind(card('a', { state: 'TODO' }))).toBe('ASSIGN');
    expect(selectionKind(card('a'))).toBe('DECIDE');
    expect(selectionKind(inReview('a'))).toBe('DECIDE');
    expect(selectionKind(card('a', { state: 'APPROVED' }))).toBeNull();
    // Locked in a created column: nothing moves it.
    expect(selectionKind(card('a', { moves: [], actions: [] }))).toBeNull();
  });
});

describe('BulkDecisionDialog: rejecting', () => {
  it('needs the category and the reason of every case, and sends each its own', async () => {
    const { onDone, onClose } = open('REJECT', [card('s1'), inReview('s2')]);
    await choose(caseOf('S1').getByRole('combobox'), 'Erro de projeto');
    fireEvent.change(caseOf('S1').getByPlaceholderText('O que precisa ser corrigido'), { target: { value: 'Falta a planta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reprovar 2 casos' }));
    expect(caseOf('S2').getByText('Descreva o motivo.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();

    await choose(caseOf('S2').getByRole('combobox'), 'Erro de projeto');
    fireEvent.change(caseOf('S2').getByPlaceholderText('O que precisa ser corrigido'), { target: { value: 'Cota errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reprovar 2 casos' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post.mock.calls).toEqual([
      ['/activities/s1/transitions', { action: 'CLIENT_RETURN', expectedState: 'SENT_TO_CLIENT', rejectionCategoryId: 'c1', reason: 'Falta a planta', checklist: undefined }],
      ['/activities/s2/transitions', { action: 'REJECT', expectedState: 'IN_REVIEW', rejectionCategoryId: 'c1', reason: 'Cota errada', checklist: undefined }],
    ]);
    expect(onDone).toHaveBeenCalledWith(['s1', 's2']);
  });
});

describe('Checklist of the internal review', () => {
  const checklist = [
    { id: 'k1', label: 'Cotas conferidas' },
    { id: 'k2', label: 'Carimbo preenchido' },
  ];

  it('in bulk, each internal case answers it; the client answer does not', async () => {
    const { onClose } = open('REJECT', [inReview('s1'), card('s2')], 'CLIENT_APPROVAL', checklist);
    expect(caseOf('S2').queryByText('Cotas conferidas')).toBeNull();
    fireEvent.click(caseOf('S1').getByRole('checkbox', { name: 'Carimbo preenchido' }));
    for (const code of ['S1', 'S2']) {
      await choose(caseOf(code).getByRole('combobox'), 'Erro de projeto');
      fireEvent.change(caseOf(code).getByPlaceholderText('O que precisa ser corrigido'), { target: { value: 'Refazer' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Reprovar 2 casos' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const bodies = post.mock.calls.map(([, body]) => body as { checklist?: unknown });
    expect(bodies[0].checklist).toEqual([
      { itemId: 'k1', ok: false },
      { itemId: 'k2', ok: true },
    ]);
    expect(bodies[1].checklist).toBeUndefined();
  });

  it('approving one task waits for every item', async () => {
    post.mockResolvedValue({ activity: { id: 's1' } });
    wrap(<TransitionDialog activity={inReview('s1')} action="APPROVE" categories={[]} checklist={checklist} onClose={() => undefined} />);
    const confirm = screen.getByRole('button', { name: 'Aprovar' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cotas conferidas' }));
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Carimbo preenchido' }));
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/activities/s1/transitions',
        expect.objectContaining({
          checklist: [
            { itemId: 'k1', ok: true },
            { itemId: 'k2', ok: true },
          ],
        }),
      ),
    );
  });
});

describe('BulkDecisionDialog: approving', () => {
  it('the next executor is optional and goes with its own case', async () => {
    const { onClose } = open('APPROVE', [card('s1', { nextSteps: [step('n1')] }), card('s2', { nextSteps: [step('n2')] })]);
    await waitFor(() => expect(get).toHaveBeenCalled());
    await choose(caseOf('S2').getByRole('combobox'), 'Beltrano');
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar 2 casos' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post.mock.calls).toEqual([
      ['/activities/s1/move', { to: 'CLIENT_APPROVED', expectedState: 'SENT_TO_CLIENT', nextPartners: undefined }],
      ['/activities/s2/move', { to: 'CLIENT_APPROVED', expectedState: 'SENT_TO_CLIENT', nextPartners: [{ activityId: 'n2', partnerId: 'p2' }] }],
    ]);
  });

  it('a next step shared by two cases is asked once', () => {
    open('APPROVE', [card('s1', { nextSteps: [step('n1')] }), card('s2', { nextSteps: [step('n1')] })]);
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
  });

  it('internal approval: asks only when it releases the next step, and sends who was chosen with the approval', async () => {
    const { onClose } = open('APPROVE', [inReview('s1', { nextSteps: [step('n1')] })], 'INTERNAL_APPROVAL');
    await choose(caseOf('S1').getByRole('combobox'), 'Beltrano');
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar 1 caso' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post.mock.calls).toEqual([['/activities/s1/move', { to: 'APPROVED', expectedState: 'IN_REVIEW', nextPartners: [{ activityId: 'n1', partnerId: 'p2' }] }]]);
  });

  it('internal approval in a project that waits for the client: no question', () => {
    open('APPROVE', [inReview('s1', { nextSteps: [step('n1')] })]);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('a refused case stays with its reason and the others go on; trying again sends only it', async () => {
    post.mockImplementation((path) =>
      path.includes('s1') ? Promise.reject(new ApiError({ statusCode: 409, errorCode: 'STALE_STATE', message: 'Esta atividade mudou.' })) : Promise.resolve({}),
    );
    const { onDone, onClose } = open('APPROVE', [card('s1'), card('s2')]);
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar 2 casos' }));
    expect(await screen.findByText('Esta atividade mudou.')).toBeInTheDocument();
    expect(onDone).toHaveBeenCalledWith(['s2']);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('group', { name: /^S2/ })).toBeNull();
    post.mockReset().mockResolvedValue({});
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar 1 caso' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe('BoardPage: selecting to decide', () => {
  const column = (key: string) => ({ key, custom: false, title: key, baseState: key, canPut: true, canTake: true, requires: [], fields: [] });
  /** The board with these cards; `items` may change between two loads. */
  function serve(items: () => ActivityCard[]) {
    get.mockImplementation((path: string) => {
      if (path === '/activities') return Promise.resolve({ items: items(), truncated: false, limit: 1000, unassigned: 0 });
      if (path === '/projects/pr1/board') return Promise.resolve({ columns: ['TODO', 'IN_PROGRESS', 'SENT_TO_CLIENT'].map(column), canConfigure: false });
      if (path === '/projects/pr1') return Promise.resolve({ id: 'pr1', name: 'P', dependencyTrigger: 'CLIENT_APPROVAL', pipeline: [], rejectionCategories: [], checklist: [] });
      return Promise.resolve({ partners, projects: [{ id: 'pr1', name: 'P', active: true }] });
    });
  }
  const box = (code: string) => screen.getByRole('checkbox', { name: new RegExp(`^${code},`) });

  it('a card someone moved on after it was selected leaves the selection, by name', async () => {
    let items = [card('s1'), card('s2')];
    serve(() => items);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    wrap(<BoardPage />, client);
    fireEvent.click(await screen.findByRole('button', { name: 'Selecionar tarefas' }));
    fireEvent.click(box('S1'));
    fireEvent.click(box('S2'));
    items = [card('s1', { state: 'IN_PROGRESS', moves: [], actions: [] }), card('s2')];
    await act(() => client.invalidateQueries());
    await screen.findByRole('region', { name: 'IN_PROGRESS: 1' });
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByText(/saiu\(ram\) da seleção: S1 \(Em andamento\)/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar 1 caso' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][0]).toBe('/activities/s2/move');
  });

  it('sent cards are selected, open ones are not mixed in, and approving leaves the selection', async () => {
    const items = [card('s1'), card('s2'), card('s3', { state: 'TODO', moves: [], actions: [] })];
    serve(() => items);
    wrap(<BoardPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Selecionar tarefas' }));
    fireEvent.click(box('S1'));
    fireEvent.click(box('S2'));
    fireEvent.click(box('S3'));
    expect(screen.getByText('2 tarefas selecionadas')).toBeInTheDocument();
    expect(box('S3')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Aprovar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar 2 casos' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Selecionar tarefas' })).toBeInTheDocument());
    expect(post).toHaveBeenCalledTimes(2);
  });
});
