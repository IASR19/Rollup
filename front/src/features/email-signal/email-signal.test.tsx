import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TemplateForm } from '@/pages/admin/EmailControlPage';
import { ToastProvider } from '@/shared/ui/Toast';

import { todayLocal } from '@/lib/format';

import { parseEmails } from './api';
import { ClientReportDialog } from './ClientReportDialog';
import { EmailSignalDialog } from './EmailSignalDialog';

const WAIT = { timeout: 5000 };

const calls = vi.hoisted(() => ({ put: [] as unknown[], download: [] as unknown[], preview: null as unknown }));
vi.mock('@/shared/api/client', async (original) => ({
  ...(await original<typeof import('@/shared/api/client')>()),
  api: {
    get: vi.fn(async () => calls.preview),
    put: vi.fn(async (_url: string, body: unknown) => {
      calls.put.push(body);
      return { projectId: 'pr1', custom: true, ...(body as object) };
    }),
  },
  download: vi.fn(async (...args: unknown[]) => {
    calls.download.push(args);
  }),
}));

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  calls.put = [];
  calls.download = [];
});

const base = {
  projectId: 'pr1',
  custom: true,
  defaults: { subject: 'Padrão {site}', body: 'Corpo padrão {tabela} {valores} {valor}', columns: ['SIGLA', 'VALUE'] as ('SIGLA' | 'VALUE')[] },
};

describe('Controle de e-mail', () => {
  it('reads the copy list split by ; , spaces and lines', () => {
    expect(parseEmails('a@x.com; b@x.com,c@x.com\n d@x.com  ')).toEqual(['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com']);
  });

  it('saves the checked columns in the order set with the arrows', async () => {
    wrap(<TemplateForm initial={{ ...base, subject: 'S', body: '{tabela}', cc: ['time@x.com'], columns: ['SIGLA', 'CLIENT_CODE', 'SITE'] }} />);
    // Unchecked columns come after the chosen ones: check Deadline, uncheck Código do cliente.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Deadline' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Código do cliente' }));
    // Site goes up twice: above Código do cliente, then above Sigla.
    fireEvent.click(screen.getByRole('button', { name: 'Subir Site' }));
    fireEvent.click(screen.getByRole('button', { name: 'Subir Site' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar modelo' }));
    await screen.findByText('Modelo de e-mail salvo.', undefined, WAIT);
    expect(calls.put[0]).toEqual({ subject: 'S', body: '{tabela}', cc: ['time@x.com'], columns: ['SITE', 'SIGLA', 'DEADLINE'] });
  });
});

describe('Restaurar padrão', () => {
  it('brings back the default text and columns the API sent', async () => {
    wrap(<TemplateForm initial={{ ...base, subject: 'Meu', body: 'Meu corpo {tabela}', cc: [], columns: ['DEADLINE'] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar padrão' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar modelo' }));
    await screen.findByText('Modelo de e-mail salvo.', undefined, WAIT);
    expect(calls.put[0]).toEqual({ subject: 'Padrão {site}', body: 'Corpo padrão {tabela} {valores} {valor}', cc: [], columns: ['SIGLA', 'VALUE'] });
  });
});

describe('Sinalizar via e-mail', () => {
  it('shows who gets it, warns when the executor has no login, and downloads the draft', async () => {
    calls.preview = {
      to: [],
      cc: ['time@x.com'],
      subject: '[Vivo Sirius] Demanda de Pré-Solução - Site CE588624',
      html: '<p>tabela</p>',
      count: 2,
      executor: 'Executor A',
      missingRecipient: true,
      missingPrice: true,
    };
    wrap(<EmailSignalDialog target={{ partnerId: 'p1', activityIds: ['a1', 'a2'] }} onClose={() => {}} />);
    await screen.findByText('[Vivo Sirius] Demanda de Pré-Solução - Site CE588624', undefined, WAIT);
    expect(screen.getByText('time@x.com')).toBeTruthy();
    expect(screen.getByText(/não tem login no Rollup/)).toBeTruthy();
    expect(screen.getByText(/sem valor no projeto/)).toBeTruthy();
    expect(screen.getByText('Executor A · 2 tarefas')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir no Outlook' }));
    await vi.waitFor(() => expect(calls.download).toHaveLength(1), WAIT);
    expect(calls.download[0]).toEqual(['/email-signal/eml', { partnerId: 'p1', activityIds: 'a1,a2', siteIds: undefined, projectDeliverableId: undefined }]);
  });
});

describe('Reporte diário ao cliente', () => {
  it('shows the report of the day and downloads its draft', async () => {
    calls.preview = { date: todayLocal(), count: 6, cc: ['time@x.com'], subject: '[Vivo] Reporte diário — War rooms enviados para análise', html: '<p>tabela</p>' };
    wrap(<ClientReportDialog projectId="pr1" onClose={() => {}} />);
    await screen.findByText('[Vivo] Reporte diário — War rooms enviados para análise', undefined, WAIT);
    expect(screen.getByText('6 atividades enviadas nesse dia')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir no Outlook' }));
    await vi.waitFor(() => expect(calls.download).toHaveLength(1), WAIT);
    expect(calls.download[0]).toEqual(['/email-signal/client-report/eml', { projectId: 'pr1', date: todayLocal() }]);
  });

  it('a day with nothing sent: says so and offers no draft', async () => {
    calls.preview = { date: '2020-01-01', count: 0, cc: [], subject: 'x', html: '' };
    wrap(<ClientReportDialog projectId="pr1" onClose={() => {}} />);
    await screen.findByText(/Nenhuma atividade deste projeto foi enviada ao cliente/, undefined, WAIT);
    expect((screen.getByRole('button', { name: 'Abrir no Outlook' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
