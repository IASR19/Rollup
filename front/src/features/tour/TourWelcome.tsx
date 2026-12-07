import { Play } from 'lucide-react';

import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';

/**
 * Before every tour: "Começar" or "Pular". The first time (auto) it says it only opens by itself
 * once; from "Ver tutorial" (manual) it only asks whether to run it again.
 */
export function TourWelcome({ mode, onStart, onSkip }: { mode: 'auto' | 'manual' | null; onStart: () => void; onSkip: () => void }) {
  return (
    <ConfirmDialog
      open={mode !== null}
      title={mode === 'manual' ? 'Quer refazer o tutorial?' : 'Boas-vindas ao Rollup'}
      confirmLabel="Começar"
      confirmIcon={<Play size={15} />}
      cancelLabel="Pular"
      onConfirm={onStart}
      onClose={onSkip}
    >
      {mode === 'manual' ? (
        'O tutorial passa de novo por cada tela, desde o começo. Dá para sair a qualquer momento.'
      ) : (
        <>
          <span>Um tutorial rápido mostra onde fica cada coisa e para que serve, tela por tela. Leva uns 2 minutos.</span>
          <span>Ele só abre sozinho desta vez. Se pular, ele fica guardado em “Ver tutorial”, no menu, para quando você quiser.</span>
        </>
      )}
    </ConfirmDialog>
  );
}
