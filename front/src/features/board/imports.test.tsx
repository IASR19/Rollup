import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ActivityCard } from '@/features/activities/types';
import { uploadFile } from '@/features/activities/upload';
import { demoActivity } from '@/features/tour/demo';
import BoardPage from '@/pages/admin/BoardPage';
import { api, ApiError } from '@/shared/api/client';
import { ToastProvider } from '@/shared/ui/Toast';

import { firstSteps, sendLinks } from './documents';
import { ImportDocumentsDialog } from './ImportDocumentsDialog';

vi.mock('@/context/area', () => ({ useArea: () => ({ base: '/admin', canEdit: true }) }));
vi.mock('@/features/activities/upload', async (original) => ({ ...(await original<typeof import('@/features/activities/upload')>()), uploadFile: vi.fn() }));

const upload = vi.mocked(uploadFile);
const post = vi.spyOn(api, 'post');
const get = vi.spyOn(api, 'get');

const task = (id: string, over: Partial<ActivityCard> = {}): ActivityCard => {
  const demo = demoActivity();
  return {
    ...demo,
    id,
    projectDeliverableId: 'wr',
    site: { ...demo.site, id: `site-${id}`, siteCode: id.toUpperCase() },
    deliverable: { ...demo.deliverable, name: 'PPI' },
    ...over,
  };
};
const file = (path: string) => {
  const f = new File(['x'], path.split('/').pop()!);
  Object.defineProperty(f, 'webkitRelativePath', { value: path });
  return f;
};
const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/admin/quadro?projectId=pr1']}>
        <ToastProvider>{ui}</ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  upload.mockReset().mockResolvedValue({} as never);
  post.mockReset().mockResolvedValue({ updated: 2, skipped: 0, datesUpdated: 1 });
  get.mockReset().mockResolvedValue({ allowedExtensions: ['pdf'] });
});

/** The step after t1 on the same site. */
const ppi = task('t1-ppi', { projectDeliverableId: 'ppi', site: task('t1').site, deliverable: { typeId: 'x', code: 'BOQ', name: 'BOQ' } });

describe('firstSteps', () => {
  it('is the first step in the flow of each site, even when it is already done and the next one is open', () => {
    const wr = (over: Partial<ActivityCard>) => task('t1', { projectDeliverableId: 'wr', ...over });
    const ids = (cards: ActivityCard[]) => firstSteps(cards, ['wr', 'ppi']).map((e) => [e.task.id, e.next]);
    expect(ids([ppi, wr({})])).toEqual([['t1', ['BOQ']]]);
    expect(ids([ppi, wr({ state: 'CLIENT_APPROVED' })])).toEqual([['t1', ['BOQ']]]);
    // Out of this site's flow: the next one is the first.
    expect(ids([ppi, wr({ state: 'NOT_APPLICABLE' })])).toEqual([['t1-ppi', []]]);
    // Nothing left to do on the site.
    expect(ids([wr({ state: 'CLIENT_APPROVED' })])).toEqual([]);
  });
});

describe('ImportDocumentsDialog', () => {
  const open = async (paths: string[]) => {
    const onClose = vi.fn();
    // The filter finds one task of t1 (not its first step) and t2; t9 is out of it.
    get.mockImplementation((path: string, q?: object) => {
      if (path !== '/activities') return Promise.resolve({ allowedExtensions: ['pdf'] });
      return Promise.resolve({ items: q && 'search' in q ? [ppi, task('t2')] : [ppi, task('t1'), task('t2'), task('t9')], truncated: false, limit: 3000 });
    });
    wrap(<ImportDocumentsDialog projectId="pr1" stepIds={['wr', 'ppi']} query={{ projectId: 'pr1', search: 'x' }} fields={[]} filtered onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Pasta com os documentos'), { target: { files: paths.map(file) } });
    await screen.findByRole('group', { name: 'Tarefas' });
    return onClose;
  };
  const docs = () => within(screen.getByRole('group', { name: 'Documentos' }));
  const tasks = () => within(screen.getByRole('group', { name: 'Tarefas' }));
  const link = (doc: RegExp, code: string) => {
    fireEvent.click(docs().getByRole('button', { name: doc }));
    fireEvent.click(tasks().getByRole('button', { name: new RegExp(`^${code} `) }));
  };

  it('offers only the first step of each site of the board, and says where else it goes', async () => {
    await open(['Pacotes/a.pdf']);
    expect(
      tasks()
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['T1 · PPI', 'T2 · PPI']);
    expect(tasks().getByText('Vai também para BOQ')).toBeInTheDocument();
  });

  it('links documents to tasks and sends each one to its own; a refused one stays to try again', async () => {
    upload.mockImplementation((f) => (f.name === 'b.pdf' ? Promise.reject(new ApiError({ statusCode: 400, errorCode: 'X', message: 'Recusado.' })) : Promise.resolve({} as never)));
    const onClose = await open(['Pacotes/a.pdf', 'Pacotes/b.pdf', 'Pacotes/c.exe']);
    expect(await docs().findByText(/Tipo não aceito \(\.exe\)/)).toBeInTheDocument();
    link(/a\.pdf/, 'T1');
    link(/b\.pdf/, 'T2');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar (2 ligações)' }));
    expect(await screen.findByText(/Recusado\./)).toBeInTheDocument();
    expect(upload.mock.calls.map(([f, t]) => [f.name, t])).toEqual([
      ['a.pdf', { purpose: 'INPUT_PACKAGE', siteId: 'site-t1', activityId: 't1', fieldId: null }],
      ['b.pdf', { purpose: 'INPUT_PACKAGE', siteId: 'site-t2', activityId: 't2', fieldId: null }],
    ]);
    expect(onClose).not.toHaveBeenCalled();
    upload.mockReset().mockResolvedValue({} as never);
    fireEvent.click(screen.getByRole('button', { name: 'Enviar (1 ligação)' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('a subfolder links all its documents; clicking again undoes it', async () => {
    await open(['Pacotes/S1/a.pdf', 'Pacotes/S1/b.pdf', 'Pacotes/solto.pdf']);
    link(/S1 \(2\)/, 'T1');
    expect(screen.getByRole('button', { name: 'Enviar (2 ligações)' })).toBeEnabled();
    fireEvent.click(tasks().getByRole('button', { name: /^T1 / }));
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
  });

  it('waits and goes on when the API asks to slow down', async () => {
    upload.mockRejectedValueOnce(new ApiError({ statusCode: 429, errorCode: 'RATE', message: 'Muitas.' }));
    const doc = { id: 'd0', file: file('P/a.pdf'), dir: '', problem: null };
    expect(await sendLinks([{ doc, task: task('t1') }], null, () => undefined, { gapMs: 0, pauseMs: 1 })).toEqual({});
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('spaces the files of a big batch after the first ones', async () => {
    const links = Array.from({ length: 25 }, (_, i) => ({ doc: { id: `d${i}`, file: file('P/a.pdf'), dir: '', problem: null }, task: task('t1') }));
    const start = Date.now();
    await sendLinks(links, null, () => undefined, { gapMs: 40, pauseMs: 1 });
    expect(upload).toHaveBeenCalledTimes(25);
    // 5 past the burst: the first goes at once, the other 4 wait their turn.
    expect(Date.now() - start).toBeGreaterThanOrEqual(150);
  });
});

describe('BoardPage: demanding', () => {
  it('asks about the planned dates before assigning and sends only the changed ones', async () => {
    const column = { key: 'TODO', custom: false, title: 'A fazer', baseState: 'TODO', canPut: true, canTake: true, requires: [], fields: [] };
    get.mockImplementation((path: string) => {
      if (path === '/activities') return Promise.resolve({ items: [task('t1', { plannedDate: '2027-01-10' }), task('t2')], truncated: false, limit: 3000, unassigned: 0 });
      if (path === '/projects/pr1/board') return Promise.resolve({ columns: [column], canConfigure: false });
      if (path === '/projects/pr1') return Promise.resolve({ id: 'pr1', name: 'P', pipeline: [], rejectionCategories: [], attachmentFields: [], checklist: [] });
      return Promise.resolve({ partners: [{ id: 'p2', name: 'Beltrano', active: true }], projects: [{ id: 'pr1', name: 'P', active: true }] });
    });
    wrap(<BoardPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Selecionar tarefas' }));
    for (const code of ['T1', 'T2']) fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(`^${code},`) }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Atribuir a' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Beltrano' }));
    fireEvent.click(screen.getByRole('button', { name: 'Atribuir' }));

    expect(await screen.findByText('Demandar 2 tarefas para Beltrano')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Data plan de T2 · PPI'), { target: { value: '2027-02-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Demandar e alterar 1 data' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/activities/assign', {
        projectId: 'pr1',
        activityIds: ['t1', 't2'],
        partnerId: 'p2',
        dates: [{ activityId: 't2', plannedDate: '2027-02-20' }],
      }),
    );
    // The e-mail to the executor is offered only after the dates are saved.
    expect(await screen.findByRole('button', { name: 'Sinalizar via e-mail' })).toBeInTheDocument();
  });
});
