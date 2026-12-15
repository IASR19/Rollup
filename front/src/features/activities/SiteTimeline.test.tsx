import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { SiteTimeline } from './SiteTimeline';
import { milestones } from './timeline';
import type { TimelineStep } from './types';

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

  it('a returned document hides the dates of the previous revision', () => {
    expect(milestones(step({ state: 'IN_PROGRESS' })).map((m) => m.label)).toEqual(['Iniciado']);
    expect(milestones(step({ state: 'DELIVERED' })).map((m) => m.label)).toEqual(['Iniciado', 'Entregue']);
  });
});
