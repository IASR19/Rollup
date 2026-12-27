import { useMutation } from '@tanstack/react-query';

import { api } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Note } from '@/shared/ui/Feedback';

import type { UserRow } from './types';

interface SendResult {
  recipients: { id: string; name: string; emailSent: boolean }[];
}

const names = (list: { name: string }[]) => list.map((p) => p.name).join(', ');

/** Sends the weekly report now, and says who the e-mail did not reach. Mounted while open. */
export function SendWeeklyReportDialog({ users, onClose }: { users: UserRow[]; onClose: () => void }) {
  const targets = users.filter((u) => u.active && u.notifications?.weeklyReport);
  const send = useMutation({ mutationFn: () => api.post<SendResult>('/notifications/weekly-report') });

  if (send.data) {
    const sent = send.data.recipients.filter((r) => r.emailSent);
    const failed = send.data.recipients.filter((r) => !r.emailSent);
    return (
      <ConfirmDialog open title="Relatório semanal" confirmLabel="Entendi" cancelLabel="Fechar" onConfirm={onClose} onClose={onClose}>
        {!send.data.recipients.length && <span>Nada foi enviado: não houve atividade nos últimos 7 dias, ou ninguém está com o relatório semanal ligado.</span>}
        {sent.length > 0 && <Note tone="green">E-mail enviado para: {names(sent)}.</Note>}
        {failed.length > 0 && <Note tone="red">O e-mail não saiu para: {names(failed)}. O relatório ficou no sininho dessas pessoas.</Note>}
      </ConfirmDialog>
    );
  }
  return (
    <ConfirmDialog
      open
      title="Enviar o relatório semanal agora?"
      confirmLabel={send.isPending ? 'Enviando' : 'Enviar agora'}
      confirmDisabled={!targets.length}
      busy={send.isPending}
      error={send.error}
      onConfirm={() => send.mutate()}
      onClose={onClose}
    >
      <span>O relatório cobre os últimos 7 dias, contando hoje (na segunda, a semana que acabou), e vai por e-mail e no sininho.</span>
      <span>{targets.length ? `Recebem: ${names(targets)}.` : 'Nenhum administrador está com o relatório semanal ligado.'}</span>
    </ConfirmDialog>
  );
}
