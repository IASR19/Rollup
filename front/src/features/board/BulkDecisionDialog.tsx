import { Box } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { refreshTasks } from '@/features/activities/queries';
import { ReviewChecklist } from '@/features/activities/ReviewChecklist';
import type { ActivityCard, ChecklistItem } from '@/features/activities/types';
import { useLookups } from '@/features/projects/queries';
import { type DependencyTrigger, revisionLabel, STATE_LABEL, STATE_TONE } from '@/features/projects/types';
import { Note, StatusChip } from '@/shared/ui/Feedback';
import { SelectInput, TextArea } from '@/shared/ui/Fields';
import { FormDialog } from '@/shared/ui/FormDialog';
import { useToast } from '@/shared/ui/Toast';
import { tokens } from '@/theme/tokens';

import { decideAll, type Decision, isClientAnswer, type Rejection, stepsToAssign } from './decide';

const EMPTY: Rejection = { categoryId: '', reason: '', met: [] };
const cases = (n: number) => (n === 1 ? '1 caso' : `${n} casos`);

/**
 * Approves or rejects the selected cards, each with its own answer: rejecting asks the category and
 * the reason of every one; approving offers, optionally, who does each next step nobody has. The
 * ones the API refuses stay in the dialog with the reason, to try again.
 */
export function BulkDecisionDialog({
  trigger,
  decision,
  cards,
  categories,
  checklistOf,
  onDone,
  onClose,
}: {
  trigger: DependencyTrigger | undefined;
  decision: Decision;
  cards: ActivityCard[];
  categories: { id: string; name: string }[];
  /** Checklist of each card's document (answered when the internal review rejects). */
  checklistOf: (card: ActivityCard) => ChecklistItem[];
  /** Ids already decided: they leave the selection. */
  onDone: (ids: string[]) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const lookups = useLookups();
  // The cards as they were when it opened: the board refreshes behind.
  const [left, setLeft] = useState(cards);
  const [rejections, setRejections] = useState<Record<string, Rejection>>({});
  const [partnerOf, setPartnerOf] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const [progress, setProgress] = useState(0);
  const rejecting = decision === 'REJECT';

  const run = useMutation({
    mutationFn: () => decideAll({ trigger, decision, cards: left, rejections, checklistOf, partnerOf, onProgress: setProgress }),
    onSuccess: (res) => {
      const pending = left.filter((c) => res.failed[c.id]);
      const verb = rejecting ? 'reprovado(s)' : 'aprovado(s)';
      if (res.done.length) toast(`${cases(res.done.length)} ${verb}.`);
      setLeft(pending);
      setFailed(res.failed);
      onDone(res.done);
      if (!pending.length) onClose();
    },
    onSettled: () => refreshTasks(qc),
  });

  const rejectionOf = (id: string) => rejections[id] ?? EMPTY;
  const setRejection = (id: string, patch: Partial<Rejection>) => setRejections((all) => ({ ...all, [id]: { ...(all[id] ?? EMPTY), ...patch } }));
  const submit = () => {
    setTried(true);
    if (rejecting && left.some((c) => !rejectionOf(c.id).categoryId || !rejectionOf(c.id).reason.trim())) return;
    setProgress(0);
    run.mutate();
  };

  const partners = [{ value: '', label: 'Associar depois' }, ...(lookups.data?.partners ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: p.name }))];
  // Two cards may lead to the same next step (parallel documents of a site): asked once.
  const asked = new Set<string>();
  const rows = left.map((card) => {
    const steps = rejecting ? [] : stepsToAssign(card, trigger).filter((s) => !asked.has(s.id));
    for (const s of steps) asked.add(s.id);
    return { card, steps };
  });
  const failures = Object.keys(failed).length;

  return (
    <FormDialog
      title={`${rejecting ? 'Reprovar' : 'Aprovar'} ${cases(left.length)}`}
      subtitle={
        rejecting
          ? 'Cada caso volta para "Em andamento" na próxima revisão, e o executor é avisado por e-mail com o motivo.'
          : `O executor de cada caso é avisado por e-mail.${asked.size ? ' Se quiser, já escolha quem faz as próximas etapas que estão sem executor.' : ''}`
      }
      onClose={onClose}
      onSubmit={submit}
      busy={run.isPending}
      error={run.error}
      submitLabel={`${rejecting ? 'Reprovar' : 'Aprovar'} ${cases(left.length)}`}
      busyLabel={`${rejecting ? 'Reprovando' : 'Aprovando'} ${progress} de ${left.length}`}
      submitDisabled={rejecting && !categories.length}
      submitVariant={rejecting ? 'danger' : 'cta'}
      maxWidth={760}
      dismissible={!rejecting}
    >
      {failures > 0 && !run.isPending && (
        <Note tone="red">
          {cases(failures)} não {failures === 1 ? 'foi concluído' : 'foram concluídos'}. Veja o motivo em cada um; se a tarefa mudou de etapa, feche e confira no quadro.
        </Note>
      )}
      {rejecting && !categories.length && <Note tone="yellow">Este projeto não tem categorias de reprovação ativas. Cadastre na configuração do projeto.</Note>}
      {rows.map(({ card, steps }) => {
        const place = card.site.name || card.site.city;
        const r = rejectionOf(card.id);
        return (
          <Box
            key={card.id}
            component="fieldset"
            disabled={run.isPending}
            aria-label={`${card.site.siteCode} · ${card.deliverable.name}`}
            sx={{ m: 0, p: 2, minWidth: 0, border: `1px solid ${tokens.line}`, borderRadius: `${tokens.radius}px`, display: 'flex', flexDirection: 'column', gap: 1.5 }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Box sx={{ fontWeight: 700, fontSize: 14, color: tokens.ink, overflowWrap: 'anywhere' }}>
                {card.site.siteCode} · {card.deliverable.name}
              </Box>
              <StatusChip label={STATE_LABEL[card.state]} tone={STATE_TONE[card.state]} />
              <Box sx={{ width: '100%', fontSize: 13, color: tokens.muted, overflowWrap: 'anywhere' }}>
                {[place, revisionLabel(card.revision), card.partner?.name ?? 'Sem executor'].filter(Boolean).join(' · ')}
              </Box>
            </Box>
            {failed[card.id] && !run.isPending && <Note tone="red">{failed[card.id]}</Note>}
            {rejecting && (
              <>
                <SelectInput
                  label="Categoria"
                  value={r.categoryId}
                  onValueChange={(v) => setRejection(card.id, { categoryId: v })}
                  placeholder="Escolha a categoria"
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                  error={tried && !r.categoryId ? 'Escolha uma categoria.' : undefined}
                  disabled={run.isPending}
                  required
                />
                <TextArea
                  label="Motivo"
                  value={r.reason}
                  onValueChange={(v) => setRejection(card.id, { reason: v })}
                  rows={2}
                  placeholder="O que precisa ser corrigido"
                  error={tried && !r.reason.trim() ? 'Descreva o motivo.' : undefined}
                  inputProps={{ maxLength: 2000 }}
                  required
                />
                {!isClientAnswer(card) && (
                  <ReviewChecklist
                    items={checklistOf(card)}
                    met={r.met}
                    onChange={(met) => setRejection(card.id, { met })}
                    help="Marque o que está ok. O que ficar sem marcar é registrado como não atendido."
                  />
                )}
              </>
            )}
            {steps.map((s) => (
              <SelectInput
                key={s.id}
                label={`Quem vai fazer ${s.name}? (opcional)`}
                value={partnerOf[s.id] ?? ''}
                onValueChange={(v) => setPartnerOf((all) => ({ ...all, [s.id]: v }))}
                options={partners}
                disabled={run.isPending}
              />
            ))}
          </Box>
        );
      })}
    </FormDialog>
  );
}
