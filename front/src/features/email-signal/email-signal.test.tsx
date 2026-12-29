import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TemplateForm } from '@/pages/admin/EmailControlPage';
import { ToastProvider } from '@/shared/ui/Toast';


import { parseEmails } from './api';
import { ClientReportDialog } from './ClientReportDialog';
import { EmailSignalDialog } from './EmailSignalDialog';

const WAIT = { timeout: 5000 };

const calls = vi.hoisted(() => ({ put: [] as unknown[], download: [] as unknown[], preview: null as unknown, post: [] as [string, unknown][], onPost: (_path: string): unknown => null }));
vi.mock('@/shared/api/client', async (original) => ({
  ...(await original<typeof import('@/shared/api/client')>()),
  api: {
    get: vi.fn(async () => calls.preview),
    post: vi.fn(async (path: string, body: unknown) => {
      calls.post.push([path, body]);
      return calls.onPost(path);
    }),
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
  kind: 'DEMAND' as const,
  custom: true,
  to: [],
  defaults: { subject: 'Padrão {site}', body: 'Corpo padrão {tabela} {valores} {valor}', columns: ['SIGLA', 'VALUE'] },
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
    expect(calls.put[0]).toEqual({ subject: 'S', body: '{tabela}', to: [], cc: ['time@x.com'], columns: ['SITE', 'SIGLA', 'DEADLINE'] });
    // The demand goes to the executor: no recipient field.
    expect(screen.queryByLabelText('Para')).toBeNull();
  });

  it('the report to the client has its recipients, its own columns and fields', async () => {
    wrap(
      <TemplateForm
        initial={{
          ...base,
          kind: 'CLIENT_REPORT',
          subject: 'Reporte {data}',
          body: '{tabela}',
          to: ['cliente@vivo.test'],
          cc: [],
          columns: ['ACTIVITY', 'SIGLA'],
          defaults: { subject: 'R', body: '{tabela}', columns: ['ACTIVITY', 'SIGLA', 'SENT_DATE'] },
        }}
      />,
    );
    expect(screen.getByText('E-mail de reporte para Vivo')).toBeTruthy();
    expect(screen.getByText('{resumo}')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'Valor' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Para'), { target: { value: 'cliente@vivo.test; outro@vivo.test' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Data real' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar modelo' }));
    await screen.findByText('Modelo de e-mail salvo.', undefined, WAIT);
    expect(calls.put[0]).toEqual({
      subject: 'Reporte {data}',
      body: '{tabela}',
      to: ['cliente@vivo.test', 'outro@vivo.test'],
      cc: [],
      columns: ['ACTIVITY', 'SIGLA', 'SENT_DATE'],
    });
  });
});

describe('Restaurar padrão', () => {
  it('brings back the default text and columns the API sent', async () => {
    wrap(<TemplateForm initial={{ ...base, subject: 'Meu', body: 'Meu corpo {tabela}', cc: [], columns: ['DEADLINE'] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar padrão' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar modelo' }));
    await screen.findByText('Modelo de e-mail salvo.', undefined, WAIT);
    expect(calls.put[0]).toEqual({ subject: 'Padrão {site}', body: 'Corpo padrão {tabela} {valores} {valor}', to: [], cc: [], columns: ['SIGLA', 'VALUE'] });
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
  const REPORTED = '2026-12-29T05:00:00.000Z';
  const pending = [
    { id: 'a1', siteCode: 'CEIIP', activity: 'WR', sentAt: '2026-12-28T23:30:00.000Z' },
    { id: 'a2', siteCode: 'CEXXB', activity: 'PPI', sentAt: '2026-12-29T04:00:00.000Z' },
  ];
  const post = (path: string) => {
    if (path.endsWith('/preview')) return { count: 2, to: ['cliente@vivo.test'], cc: [], subject: 'Assunto do reporte', html: '<p>tabela</p>' };
    calls.preview = { pending: [], reports: [{ id: 'r1', reportedAt: REPORTED, initial: false, count: 1 }] };
    return { id: 'r1', reportedAt: REPORTED, count: 1 };
  };

  beforeEach(() => {
    calls.post = [];
    calls.onPost = post;
    calls.preview = { pending, reports: [] };
  });

  it('reports only the ticked tasks: marks them, then downloads that report', async () => {
    wrap(<ClientReportDialog projectId="pr1" onClose={() => {}} />);
    await screen.findByText('Assunto do reporte', undefined, WAIT);
    expect(screen.getByText('2 atividades ainda não reportadas')).toBeTruthy();
    const submit = () => screen.getByRole('button', { name: 'Abrir no Outlook' }) as HTMLButtonElement;
    fireEvent.click(screen.getByRole('checkbox', { name: /CEXXB/ }));
    // The preview still shows the previous list: nothing is marked until it catches up.
    expect(submit().disabled).toBe(true);
    await vi.waitFor(() => expect(submit().disabled).toBe(false), WAIT);
    fireEvent.click(submit());
    await vi.waitFor(() => expect(calls.download).toHaveLength(1), WAIT);
    expect(calls.post).toContainEqual(['/email-signal/client-report/mark', { projectId: 'pr1', activityIds: ['a1'] }]);
    expect(calls.download[0]).toEqual(['/email-signal/client-report/eml', { projectId: 'pr1', reportId: 'r1' }]);
    fireEvent.click(await screen.findByRole('button', { name: 'Desfazer este reporte' }, WAIT));
    // Asks first.
    expect(calls.post.filter(([path]) => String(path).endsWith('/undo'))).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Desfazer' }, WAIT));
    await vi.waitFor(() => expect(calls.post).toContainEqual(['/email-signal/client-report/undo', { projectId: 'pr1', reportId: 'r1' }]), WAIT);
  });

  it('marks as reported without an e-mail', async () => {
    wrap(<ClientReportDialog projectId="pr1" onClose={() => {}} />);
    await screen.findByText('Assunto do reporte', undefined, WAIT);
    fireEvent.click(screen.getByRole('button', { name: /Já reportei/ }));
    await screen.findByRole('button', { name: 'Desfazer este reporte' }, WAIT);
    expect(calls.post).toContainEqual(['/email-signal/client-report/mark', { projectId: 'pr1', activityIds: ['a1', 'a2'] }]);
    expect(calls.download).toHaveLength(0);
  });

  it('the initial load has no draft to download', async () => {
    calls.preview = { pending: [], reports: [{ id: 'r0', reportedAt: REPORTED, initial: true, count: 9 }] };
    wrap(<ClientReportDialog projectId="pr1" onClose={() => {}} />);
    fireEvent.mouseDown(await screen.findByRole('combobox', undefined, WAIT));
    fireEvent.click(await screen.findByRole('option', { name: 'Enviadas até 27/12/2026 · 9 atividades' }, WAIT));
    expect(((await screen.findByRole('button', { name: 'Baixar de novo' }, WAIT)) as HTMLButtonElement).disabled).toBe(true);
  });

  it('nothing left to report: says so and offers no draft', async () => {
    calls.preview = { pending: [], reports: [] };
    wrap(<ClientReportDialog projectId="pr1" onClose={() => {}} />);
    await screen.findByText(/já foi reportado/, undefined, WAIT);
    expect((screen.getByRole('button', { name: 'Abrir no Outlook' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
