import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ToastProvider } from '@/shared/ui/Toast';

import { PreviousFiles } from './PreviousFiles';
import type { FileItem, TimelineStep } from './types';

const step = (id: string, name: string): TimelineStep => ({
  id,
  code: name,
  name,
  state: 'SENT_TO_CLIENT',
  stateLabel: '',
  executor: 'Fulano',
  startedAt: null,
  deliveredAt: null,
  approvedAt: null,
  sentAt: null,
  clientApprovedAt: null,
});
const file = (id: string, kind: FileItem['kind'], revision: number | null, activityId = 'a1'): FileItem => ({
  id,
  kind,
  name: `${id}.pdf`,
  originalName: `${id}.pdf`,
  extension: 'pdf',
  sizeBytes: 10,
  revision,
  note: null,
  uploadedAt: null,
  uploadedBy: null,
  activity: { id: activityId, deliverableName: '' },
});

describe('PreviousFiles', () => {
  it('groups by step, newest revision first, then the task attachments; nothing can be removed', () => {
    render(
      <ToastProvider>
        <PreviousFiles
          siteCode="S1"
          steps={[step('a0', 'Vistoria'), step('a1', 'Pré-Solução'), step('a2', 'PPI')]}
          files={[file('ref', 'INPUT_PACKAGE', null), file('velho', 'SUBMISSION', 0), file('novo', 'SUBMISSION', 1)]}
        />
      </ToastProvider>,
    );
    expect(screen.getAllByRole('region')).toHaveLength(1);
    const pre = screen.getByRole('region', { name: 'Anexos de Pré-Solução' });
    expect(within(pre).getByText('Fulano')).toBeInTheDocument();
    expect(
      within(pre)
        .getAllByText(/\.pdf$/)
        .map((e) => e.textContent),
    ).toEqual(['novo.pdf', 'velho.pdf', 'ref.pdf']);
    expect(within(pre).getByText('Enviado pelo executor · REV01')).toBeInTheDocument();
    expect(within(pre).queryByRole('button', { name: /Excluir/ })).not.toBeInTheDocument();
  });
});
