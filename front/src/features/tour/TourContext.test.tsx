import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionUser } from '@/shared/api/client';

import { TourProvider, useTour } from './TourContext';

const auth = vi.hoisted(() => ({ user: null as SessionUser | null, markTutorialSeen: vi.fn() }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));

const person = (role: SessionUser['role'], tutorialSeen: boolean): SessionUser => ({
  id: 'u1',
  name: 'Pessoa',
  email: 'pessoa@example.test',
  role,
  superAdmin: false,
  partner: null,
  mustChangePassword: false,
  tutorialSeen,
});

function Page() {
  const tour = useTour();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <span data-testid="path">{pathname}</span>
      <button type="button" onClick={() => navigate('/outra')}>
        Outra tela
      </button>
      <button type="button" onClick={() => tour?.openReplay()}>
        Ver tutorial
      </button>
    </>
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <TourProvider>
        <Page />
      </TourProvider>
    </MemoryRouter>,
  );
}

describe('TourProvider', () => {
  beforeEach(() => {
    auth.markTutorialSeen.mockClear();
  });

  // jsdom gives every element a zero size, so the balloons fall back to the middle after the short wait.
  const hint = () => screen.findByText('Você pode ver quando quiser', {}, { timeout: 2000 });

  it('opens by itself the first time; skipping counts as seen and points at "Ver tutorial"', async () => {
    auth.user = person('PMO', false);
    renderAt('/pmo');
    expect(screen.getByText('Boas-vindas ao Rollup')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pular' }));
    expect(auth.markTutorialSeen).toHaveBeenCalledTimes(1);
    expect(await hint()).toBeInTheDocument();
  });

  it('does not open by itself once seen; a skipped replay stores nothing', () => {
    auth.user = person('PMO', true);
    renderAt('/pmo');
    expect(screen.queryByText('Boas-vindas ao Rollup')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ver tutorial' }));
    expect(screen.getByText('Quer refazer o tutorial?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pular' }));
    expect(auth.markTutorialSeen).not.toHaveBeenCalled();
  });

  it('starts on the home page of the role and continues on the next page', async () => {
    auth.user = person('PARTNER', true);
    renderAt('/parceiro/painel');
    fireEvent.click(screen.getByRole('button', { name: 'Ver tutorial' }));
    fireEvent.click(screen.getByRole('button', { name: 'Começar' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/parceiro');
    expect(await screen.findByText('1 de 10')).toBeInTheDocument();
    for (let i = 0; i < 4; i++) {
      fireEvent.click(await screen.findByRole('button', { name: 'Próximo' }));
    }
    fireEvent.click(await screen.findByRole('button', { name: 'Ir para Meu painel' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/parceiro/painel');
    // No target on screen here: the balloon falls back to the middle after a short wait.
    expect(await screen.findByText('A receber', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByText('6 de 10')).toBeInTheDocument();
    // Several balloons wait for their (absent) target in jsdom: slower than the default 5 s under load.
  }, 15_000);

  it('Esc skips the tour and points at "Ver tutorial"', async () => {
    auth.user = person('PMO', true);
    renderAt('/pmo');
    fireEvent.click(screen.getByRole('button', { name: 'Ver tutorial' }));
    fireEvent.click(screen.getByRole('button', { name: 'Começar' }));
    expect(await screen.findByText(/^1 de \d+$/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText(/^1 de \d+$/)).toBeNull();
    expect(await hint()).toBeInTheDocument();
  });

  it('leaving the tour page ends it, as skipping', async () => {
    auth.user = person('ADMIN', true);
    renderAt('/admin');
    fireEvent.click(screen.getByRole('button', { name: 'Ver tutorial' }));
    fireEvent.click(screen.getByRole('button', { name: 'Começar' }));
    expect(await screen.findByText(/^1 de/)).toBeInTheDocument();
    // As the browser's back button would (the shade blocks clicks on the page itself).
    fireEvent.click(screen.getByText('Outra tela'));
    expect(screen.queryByText(/^1 de/)).toBeNull();
    expect(await hint()).toBeInTheDocument();
  });
});
