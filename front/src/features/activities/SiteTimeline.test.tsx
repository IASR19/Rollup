import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SiteTimeline } from './SiteTimeline';
import { milestones } from './timeline';
import type { TimelineStep, TrailEntry } from './types';

const step = (over: Partial<TimelineStep>): TimelineStep => ({
  id: 'a1',
  code: 'PRE',
  name: 'Pré-Solução',
  state: 'SENT_TO_CLIENT',
  stateLabel: '',
  executor: 'Fulano',
  startedAt: '2026-12-01T12:00:00Z',
  deliveredAt: '2026-12-03T12:00:00Z',
  approvedAt: '2026-12-04T12:00:00Z',
  sentAt: '2026-12-05T12:00:00Z',
  clientApprovedAt: null,
  ...over,
});
const none = { startedAt: null, deliveredAt: null, approvedAt: null, sentAt: null };

describe('SiteTimeline', () => {
  it('names the executor of every step, also while this task still waits', () => {
    render(
      <SiteTimeline
        currentId="a2"
        steps={[
          step({}),
          step({ id: 'a2', name: 'PPI', state: 'BLOCKED', executor: 'Beltrano', ...none }),
          step({ id: 'a3', name: 'BOQ', state: 'BLOCKED', executor: null, ...none }),
        ]}
      />,
    );
    const [pre, ppi, boq] = screen.getAllByRole('listitem');
    expect(within(pre).getByText('Fulano')).toBeInTheDocument();
    expect(within(pre).getByText('Enviado ao cliente em 05/12/2026')).toBeInTheDocument();
    expect(within(ppi).getByText('Beltrano')).toBeInTheDocument();
    expect(ppi).toHaveAttribute('aria-current', 'step');
    expect(within(boq).getByText('Sem executor ainda')).toBeInTheDocument();
  });

  it('a step done before Rollup names nobody', () => {
    render(<SiteTimeline currentId="a2" steps={[step({ state: 'PRE_COMPLETED', executor: null, ...none })]} />);
    expect(screen.queryByText('Sem executor ainda')).not.toBeInTheDocument();
  });

  it('a step that does not apply has its own dot and does not break the line', () => {
    const { container } = render(
      <SiteTimeline
        currentId="a2"
        steps={[step({ state: 'CLIENT_APPROVED' }), step({ id: 'na', state: 'NOT_APPLICABLE', executor: null, ...none }), step({ id: 'a2', state: 'TODO', ...none })]}
      />,
    );
    expect(container.querySelectorAll('.lucide-minus')).toHaveLength(1);
    const line = (i: number) => getComputedStyle(screen.getAllByRole('listitem')[i].firstElementChild!).opacity;
    expect([line(0), line(1)]).toEqual(['1', '1']);
  });

  const entry = (over: Partial<TrailEntry>): TrailEntry => ({
    kind: 'DELIVERED',
    at: '2026-12-03T12:00:00Z',
    by: 'Fulano',
    byTeamMove: false,
    category: null,
    reason: null,
    uploadedBy: [],
    ...over,
  });
  const trail = [
    {
      revision: 0,
      entries: [entry({ kind: 'DELIVERED' }), entry({ kind: 'REJECTED', by: 'Ana', category: 'Desenho', reason: 'Cota errada' })],
    },
    {
      revision: 1,
      entries: [
        entry({ kind: 'DELIVERED', uploadedBy: ['Ana', 'Fulano'] }),
        entry({ kind: 'APPROVED', by: 'Bruno', at: '2026-12-04T12:00:00Z' }),
        entry({ kind: 'SENT', by: 'Ana', at: '2026-12-05T12:00:00Z', byTeamMove: true }),
      ],
    },
  ];

  it('says who approved and sent, and opens the trail of every revision', () => {
    render(<SiteTimeline currentId="a1" steps={[step({ trail })]} />);
    expect(screen.getByText('Aprovado por Bruno em 04/12/2026')).toBeInTheDocument();
    expect(screen.getByText('Enviado ao cliente por Ana em 05/12/2026')).toBeInTheDocument();
    expect(screen.queryByText('Reprovado por Ana')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Trajetória \(REV00 a REV01\)/ }));
    expect(screen.getByText('Reprovado por Ana')).toBeInTheDocument();
    expect(screen.getByText('Cota errada')).toBeInTheDocument();
    expect(screen.getByText('Desenho:')).toBeInTheDocument();
    expect(screen.getByText('Arquivos enviados por Ana, Fulano')).toBeInTheDocument();
    expect(screen.getByText('Aprovado por Bruno')).toBeInTheDocument();
    expect(screen.getByText('Enviado ao cliente por Ana, pelo quadro')).toBeInTheDocument();
  });

  it("an action taken on the board says so: in the executor's place only for what is the executor's", () => {
    const moved = (kind: TrailEntry['kind']) => entry({ kind, by: 'Ana', byTeamMove: true });
    render(<SiteTimeline currentId="a1" steps={[step({ trail: [{ revision: 0, entries: [moved('DELIVERED'), moved('APPROVED'), moved('REJECTED')] }] })]} />);
    fireEvent.click(screen.getByRole('button', { name: /Trajetória/ }));
    expect(screen.getByText('Entregue por Ana, pelo quadro, no lugar do executor')).toBeInTheDocument();
    expect(screen.getByText('Aprovado por Ana, pelo quadro, sem checklist')).toBeInTheDocument();
    expect(screen.getByText('Reprovado por Ana, pelo quadro')).toBeInTheDocument();
  });

  it('the start names who started first, with the first date', () => {
    const started = step({
      state: 'IN_PROGRESS',
      trail: [{ revision: 0, entries: [entry({ kind: 'STARTED', by: 'Fulano' }), entry({ kind: 'STARTED', by: 'Beltrano' })] }],
    });
    expect(milestones(started)[0]).toMatchObject({ label: 'Iniciado', by: 'Fulano' });
  });

  it('the client approval says who registered it; no trail, no button', () => {
    render(
      <SiteTimeline
        currentId="a1"
        steps={[
          step({
            state: 'CLIENT_APPROVED',
            clientApprovedAt: '2026-12-06T12:00:00Z',
            trail: [{ revision: 0, entries: [entry({ kind: 'CLIENT_APPROVED', by: 'Ana', at: '2026-12-06T12:00:00Z' })] }],
          }),
          step({ id: 'a2', name: 'PPI' }),
        ]}
      />,
    );
    expect(screen.getByText('Aprovado pelo cliente em 06/12/2026 (registrado por Ana)')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Trajetória/ })).toHaveLength(1);
  });

  it('a returned document hides the dates of the previous revision', () => {
    expect(milestones(step({ state: 'IN_PROGRESS' })).map((m) => m.label)).toEqual(['Iniciado']);
    expect(milestones(step({ state: 'DELIVERED' })).map((m) => m.label)).toEqual(['Iniciado', 'Entregue']);
  });
});
