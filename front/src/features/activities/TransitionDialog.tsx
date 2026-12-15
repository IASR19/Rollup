import { useState } from 'react';

import { revisionLabel } from '@/features/projects/types';
import { ApiError } from '@/shared/api/client';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { Note } from '@/shared/ui/Feedback';
import { SelectInput, TextArea } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { useToast } from '@/shared/ui/Toast';

import { NextStepExecutorField, useNextStepExecutor } from './NextStepExecutor';
import { useTransition } from './queries';
import { ACTION_LABEL, type ActivityCard, NEEDS_REASON, type TransitionAction } from './types';

const EXPLAIN: Partial<Record<TransitionAction, string>> = {
  START: 'A atividade passa para "Em andamento" e o envio de arquivos é liberado.',
  DELIVER: 'A entrega vai para a revisão interna. Enquanto a revisão não começar, você pode resgatá-la para ajustar os arquivos.',
  RECALL: 'A entrega volta para "Em andamento", na mesma revisão: você pode tirar e enviar arquivos e entregar de novo. A equipe Rollup é avisada.',
  START_REVIEW: 'Marca que a revisão interna começou.',
  APPROVE: 'Aprovação interna: a data real é registrada como hoje e o próximo documento do site pode ser liberado.',
  SEND_TO_CLIENT: 'Registra que o documento aprovado foi enviado ao cliente.',
  CLIENT_APPROVE: 'Registra a aprovação do cliente e encerra este documento. Quem fez e quem vai fazer a próxima etapa do site recebem um e-mail.',
};

/**
 * Confirms a transition. Rejections (internal or by the client) ask for a category and a reason
 * and open the next revision.
 */
export function TransitionDialog({
  activity,
  action,
  categories,
  onClose,
  onDone,
}: {
  activity: Pick<ActivityCard, 'id' | 'state' | 'revision' | 'site' | 'deliverable' | 'nextStep'>;
  action: TransitionAction;
  categories: { id: string; name: string }[];
  onClose: () => void;
  onDone?: () => void;
}) {
  const toast = useToast();
  const transition = useTransition();
  const [categoryId, setCategoryId] = useState('');
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const next = useNextStepExecutor(activity, action === 'CLIENT_APPROVE');
  const title = `${ACTION_LABEL[action]} — ${activity.site.siteCode} · ${activity.deliverable.name}`;

  const submit = () => {
    setTried(true);
    if (NEEDS_REASON.includes(action) && (!categoryId || !reason.trim())) return;
    transition.mutate(
      {
        id: activity.id,
        action,
        expectedState: activity.state,
        rejectionCategoryId: categoryId || undefined,
        reason: reason.trim() || undefined,
        nextPartnerId: next.nextPartnerId,
      },
      {
        onSuccess: () => {
          toast(`${ACTION_LABEL[action]}: feito.`);
          onDone?.();
          onClose();
        },
      },
    );
  };

  const stale = transition.error instanceof ApiError && transition.error.errorCode === 'STALE_STATE';

  if (NEEDS_REASON.includes(action)) {
    const next = revisionLabel(activity.revision + 1);
    return (
      <FormDialog
        title={title}
        subtitle={`A atividade volta para "Em andamento" na ${next}. O executor precisa enviar um arquivo novo para entregar de novo.`}
        onClose={onClose}
        onSubmit={submit}
        busy={transition.isPending}
        error={transition.error}
        submitLabel={action === 'REJECT' ? 'Reprovar' : 'Registrar devolução'}
        submitVariant="danger"
      >
        <SelectInput
          label="Categoria"
          value={categoryId}
          onValueChange={setCategoryId}
          placeholder="Escolha a categoria"
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
          error={tried && !categoryId ? 'Escolha uma categoria.' : undefined}
          required
        />
        <TextArea
          label="Motivo"
          value={reason}
          onValueChange={setReason}
          rows={4}
          placeholder="O que precisa ser corrigido"
          error={tried && !reason.trim() ? 'Descreva o motivo.' : undefined}
          required
        />
        {!categories.length && <Note tone="yellow">Este projeto não tem categorias de reprovação ativas. Cadastre na configuração do projeto.</Note>}
      </FormDialog>
    );
  }

  return (
    <ConfirmDialog
      open
      title={title}
      confirmLabel={ACTION_LABEL[action]}
      busy={transition.isPending}
      error={transition.error}
      confirmDisabled={stale || !next.ready}
      onConfirm={submit}
      onClose={onClose}
    >
      {EXPLAIN[action]}
      {stale && ' Feche e confira a situação atual antes de tentar de novo.'}
      {next.needed && <NextStepExecutorField state={next} />}
    </ConfirmDialog>
  );
}
