import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';

import { api } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { useToast } from '@/shared/ui/Toast';

/**
 * Deletes a user (logical delete on the server). An executor's login takes the executor along:
 * it leaves the lists and the assignment options, but keeps its name on past tasks.
 */
export function DeleteUserDialog({
  target,
  onClose,
}: {
  target: { userId: string; name: string; executor: boolean } | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: async () => {
      await Promise.all(['users', 'partners', 'lookups'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      toast(`${target?.name ?? 'Usuário'} excluído.`);
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open={Boolean(target)}
      title={`Excluir ${target?.name ?? ''}?`}
      confirmLabel="Excluir"
      confirmIcon={<Trash2 />}
      danger
      busy={remove.isPending}
      error={remove.error}
      onConfirm={() => target && remove.mutate(target.userId)}
      onClose={() => {
        remove.reset();
        onClose();
      }}
    >
      {target?.executor
        ? 'A pessoa perde o acesso na hora e o executor sai das listas e das opções de atribuição. As tarefas ainda não entregues ficam sem executor, para você atribuir a outro; o que ele já entregou continua no nome dele (histórico e pagamentos).'
        : 'A pessoa perde o acesso na hora e sai da lista de usuários. O nome continua no histórico do que ela fez.'}{' '}
      O e-mail fica livre para um novo cadastro.
    </ConfirmDialog>
  );
}
