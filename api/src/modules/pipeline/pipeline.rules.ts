/**
 * Pipeline rules — the single source of truth for deliverable state transitions.
 * Pure functions (no database): services load the context, ask here, then persist.
 *
 *   Aguardando liberação → A fazer → Em execução → Entregue pelo executor → Em revisão interna
 *     → Reprovado (volta para Em execução, revisão +1)
 *     → Aprovado internamente → Enviado ao cliente
 *     → Devolvido pelo cliente (volta para Em execução, revisão +1)
 *     → Aprovado pelo cliente
 *
 * While nobody has started reviewing it (Entregue), the executor may take a delivery back to
 * Em execução (RECALL) to change its files and deliver again, in the same revision.
 *
 * Steps may run in parallel: a blocked step can be started early, but it can only be DELIVERED
 * once its delivery is released — automatically when the previous step is approved, or by hand
 * (admin). Per site, a step can be marked as already completed (before Rollup) or not applicable.
 */

export enum ActivityState {
  BLOCKED = 'BLOCKED',
  TODO = 'TODO',
  IN_PROGRESS = 'IN_PROGRESS',
  DELIVERED = 'DELIVERED',
  IN_REVIEW = 'IN_REVIEW',
  APPROVED = 'APPROVED',
  SENT_TO_CLIENT = 'SENT_TO_CLIENT',
  CLIENT_APPROVED = 'CLIENT_APPROVED',
  /** Done before the project entered Rollup: counts as done for the next step, no work, no pay. */
  PRE_COMPLETED = 'PRE_COMPLETED',
  /** Not part of this site's flow: ignored by the dependency chain and the site stage. */
  NOT_APPLICABLE = 'NOT_APPLICABLE',
}

export const STATE_ORDER: ActivityState[] = [
  ActivityState.BLOCKED,
  ActivityState.TODO,
  ActivityState.IN_PROGRESS,
  ActivityState.DELIVERED,
  ActivityState.IN_REVIEW,
  ActivityState.APPROVED,
  ActivityState.SENT_TO_CLIENT,
  ActivityState.CLIENT_APPROVED,
  ActivityState.PRE_COMPLETED,
  ActivityState.NOT_APPLICABLE,
];

export const STATE_LABEL: Record<ActivityState, string> = {
  BLOCKED: 'Aguardando liberação',
  TODO: 'A fazer',
  IN_PROGRESS: 'Em execução',
  DELIVERED: 'Entregue pelo executor',
  IN_REVIEW: 'Em revisão interna',
  APPROVED: 'Aprovado internamente',
  SENT_TO_CLIENT: 'Enviado ao cliente',
  CLIENT_APPROVED: 'Aprovado pelo cliente',
  PRE_COMPLETED: 'Já concluída',
  NOT_APPLICABLE: 'Não se aplica',
};

/** Flow status an admin sets per site step (FLOW events). */
export type FlowStatus = 'ACTIVE' | 'PRE_COMPLETED' | 'NOT_APPLICABLE';

/** Steps with nothing left to do: never late, never in anybody's queue. */
export const CLOSED_STATES: ActivityState[] = [
  ActivityState.APPROVED,
  ActivityState.SENT_TO_CLIENT,
  ActivityState.CLIENT_APPROVED,
  ActivityState.PRE_COMPLETED,
  ActivityState.NOT_APPLICABLE,
];

/** A step can leave the flow (or be marked done before Rollup) only while nothing was delivered. */
export const FLOW_EDITABLE_STATES: ActivityState[] = [
  ActivityState.BLOCKED,
  ActivityState.TODO,
  ActivityState.IN_PROGRESS,
  ActivityState.PRE_COMPLETED,
  ActivityState.NOT_APPLICABLE,
];

/** Work is done from our side (deadline met) once internally approved. */
export const DONE_STATES: ActivityState[] = [
  ActivityState.APPROVED,
  ActivityState.SENT_TO_CLIENT,
  ActivityState.CLIENT_APPROVED,
];

/** "Entregue" in reports: sent to the client (including approved by the client). */
export const DELIVERED_TO_CLIENT_STATES: ActivityState[] = [
  ActivityState.SENT_TO_CLIENT,
  ActivityState.CLIENT_APPROVED,
];

export enum ReworkSource {
  INTERNAL = 'INTERNAL',
  CLIENT = 'CLIENT',
}

export enum TransitionAction {
  START = 'START',
  DELIVER = 'DELIVER',
  START_REVIEW = 'START_REVIEW',
  APPROVE = 'APPROVE',
  REJECT = 'REJECT',
  SEND_TO_CLIENT = 'SEND_TO_CLIENT',
  CLIENT_APPROVE = 'CLIENT_APPROVE',
  CLIENT_RETURN = 'CLIENT_RETURN',
  /** Executor takes back a delivery nobody has started reviewing (listed last: board drags keep REJECT). */
  RECALL = 'RECALL',
}

export const ACTION_LABEL: Record<TransitionAction, string> = {
  START: 'Iniciar',
  DELIVER: 'Entregar',
  START_REVIEW: 'Iniciar revisão',
  APPROVE: 'Aprovar',
  REJECT: 'Reprovar',
  SEND_TO_CLIENT: 'Marcar como enviado ao cliente',
  CLIENT_APPROVE: 'Registrar aprovação do cliente',
  CLIENT_RETURN: 'Registrar devolução do cliente',
  RECALL: 'Resgatar entrega',
};

export type DependencyTriggerValue = 'INTERNAL_APPROVAL' | 'CLIENT_APPROVAL';

/** Who is acting, as far as the rules care. */
export interface Actor {
  /** Admin-level operations (send to client, register the client's answer). */
  isAdmin: boolean;
  /** May approve / reject submissions (admin today; a future internal reviewer). */
  canReview: boolean;
  /** Executor of the actor (PARTNER users), null otherwise. */
  partnerId: string | null;
}

export interface TransitionContext {
  state: ActivityState;
  deliverableName: string;
  /** Executor assigned to the activity. */
  partnerId: string | null;
  inputPackageReady: boolean;
  /** Previous deliverable of the same site (null for the first one). */
  predecessor: { name: string; state: ActivityState } | null;
  dependencyTrigger: DependencyTriggerValue;
  /** A submission (file) exists for the current revision. */
  hasSubmissionForRevision: boolean;
  /** Delivery released (previous step approved, or released by hand). */
  deliveryReleased: boolean;
  /** The deliverable needs the AI pre-review before its first delivery. */
  aiReviewRequired: boolean;
  /** Status of the AI pre-review for the current revision (null = never requested). */
  aiReviewStatus: AiReviewStatus | null;
  /** Why it failed (`FILE_UNREADABLE`: the executor may upload another file and ask again). */
  aiReviewErrorCode?: string | null;
  /** Done, but after a recall the analysed file was swapped: the pre-review is asked again. */
  aiReviewStale?: boolean;
}

export type AiReviewStatus = 'QUEUED' | 'PROCESSING' | 'DONE' | 'FAILED' | 'WAIVED';

export interface TransitionInput {
  rejectionCategoryId?: string | null;
  reason?: string | null;
  /**
   * Admin moving the card in the executor's place (board): the executor-side requirements (input
   * package, release, file, AI pre-review) are waived. Ignored for anyone but an admin.
   */
  override?: boolean;
}

export type TransitionResult =
  | { ok: true; to: ActivityState; revisionIncrement: boolean; reworkSource?: ReworkSource | null }
  | { ok: false; code: TransitionErrorCode; message: string };

export type TransitionErrorCode =
  | 'TRANSITION_NOT_ALLOWED'
  | 'TRANSITION_FORBIDDEN'
  | 'ACTIVITY_BLOCKED'
  | 'INPUT_PACKAGE_NOT_READY'
  | 'PARTNER_NOT_ASSIGNED'
  | 'SUBMISSION_REQUIRED'
  | 'REJECTION_REASON_REQUIRED'
  | 'DELIVERY_NOT_RELEASED'
  | 'AI_REVIEW_REQUIRED';

/** Whether the predecessor has reached the point that unblocks the next deliverable. */
export function predecessorSatisfied(
  predecessorState: ActivityState | null,
  trigger: DependencyTriggerValue,
): boolean {
  if (predecessorState === null) return true;
  if (predecessorState === ActivityState.PRE_COMPLETED) return true;
  if (trigger === 'CLIENT_APPROVAL') return predecessorState === ActivityState.CLIENT_APPROVED;
  return DONE_STATES.includes(predecessorState);
}

const FROM: Record<TransitionAction, ActivityState[]> = {
  // Early start (parallel work) is allowed while the step waits for the previous one.
  START: [ActivityState.TODO, ActivityState.BLOCKED],
  DELIVER: [ActivityState.IN_PROGRESS],
  START_REVIEW: [ActivityState.DELIVERED],
  APPROVE: [ActivityState.DELIVERED, ActivityState.IN_REVIEW],
  REJECT: [ActivityState.DELIVERED, ActivityState.IN_REVIEW],
  SEND_TO_CLIENT: [ActivityState.APPROVED],
  CLIENT_APPROVE: [ActivityState.SENT_TO_CLIENT],
  CLIENT_RETURN: [ActivityState.SENT_TO_CLIENT],
  RECALL: [ActivityState.DELIVERED],
};

const TO: Record<TransitionAction, ActivityState> = {
  START: ActivityState.IN_PROGRESS,
  DELIVER: ActivityState.DELIVERED,
  START_REVIEW: ActivityState.IN_REVIEW,
  APPROVE: ActivityState.APPROVED,
  REJECT: ActivityState.IN_PROGRESS,
  SEND_TO_CLIENT: ActivityState.SENT_TO_CLIENT,
  CLIENT_APPROVE: ActivityState.CLIENT_APPROVED,
  CLIENT_RETURN: ActivityState.IN_PROGRESS,
  RECALL: ActivityState.IN_PROGRESS,
};

function fail(code: TransitionErrorCode, message: string): TransitionResult {
  return { ok: false, code, message };
}

/** Why DELIVER waits for the AI pre-review (mirrored in front/src/features/ai-review/format.ts). */
export function aiReviewBlockMessage(
  status: AiReviewStatus | null,
  errorCode?: string | null,
  stale = false,
): string {
  if (stale)
    return 'Você trocou o arquivo analisado pela IA depois de resgatar a entrega. Peça a pré-revisão de novo para o arquivo atual.';
  if (status === 'FAILED')
    return errorCode === 'FILE_UNREADABLE'
      ? 'A pré-revisão da IA não conseguiu ler o arquivo. Envie outro arquivo e peça a pré-revisão de novo.'
      : 'A pré-revisão da IA falhou. Aguarde a equipe Rollup liberar a entrega.';
  return 'Antes de entregar, peça a pré-revisão da IA e aguarde o resultado.';
}

function notReleasedMessage(ctx: TransitionContext): string {
  const pred = ctx.predecessor?.name ?? 'a etapa anterior';
  const when =
    ctx.dependencyTrigger === 'CLIENT_APPROVAL'
      ? 'aprovado(a) pelo cliente'
      : 'aprovado(a) internamente';
  return `A entrega de ${ctx.deliverableName} ainda não foi liberada: ${pred} deste site precisa ser ${when} ou a equipe Rollup precisa liberar a entrega. Você pode continuar trabalhando e enviando arquivos.`;
}

/** Decides whether `actor` may apply `action` in `ctx`. */
export function evaluateTransition(
  action: TransitionAction,
  ctx: TransitionContext,
  actor: Actor,
  input: TransitionInput = {},
): TransitionResult {
  const ownsActivity = actor.partnerId !== null && actor.partnerId === ctx.partnerId;
  const override = actor.isAdmin && input.override === true;

  // Who may perform each action.
  switch (action) {
    case TransitionAction.START:
    case TransitionAction.DELIVER:
      if (!actor.isAdmin && !ownsActivity)
        return fail('TRANSITION_FORBIDDEN', 'Esta atividade não está atribuída a você.');
      break;
    case TransitionAction.START_REVIEW:
    case TransitionAction.APPROVE:
    case TransitionAction.REJECT:
      if (!actor.canReview)
        return fail(
          'TRANSITION_FORBIDDEN',
          'Somente a revisão interna pode aprovar ou reprovar entregas.',
        );
      break;
    case TransitionAction.RECALL:
      if (!ownsActivity)
        return fail('TRANSITION_FORBIDDEN', 'Só o executor da atividade pode resgatar a entrega.');
      break;
    default:
      if (!actor.isAdmin)
        return fail(
          'TRANSITION_FORBIDDEN',
          'Somente o administrador registra o envio e a resposta do cliente.',
        );
  }

  if (!FROM[action].includes(ctx.state)) {
    return fail(
      'TRANSITION_NOT_ALLOWED',
      `Não é possível "${ACTION_LABEL[action].toLowerCase()}" uma atividade em "${STATE_LABEL[ctx.state]}".`,
    );
  }

  switch (action) {
    case TransitionAction.START:
      if (!ctx.partnerId)
        return fail('PARTNER_NOT_ASSIGNED', 'Atribua um executor antes de iniciar a atividade.');
      if (!ctx.inputPackageReady && !override)
        return fail(
          'INPUT_PACKAGE_NOT_READY',
          'O pacote de entrada deste site ainda não foi marcado como pronto.',
        );
      return { ok: true, to: TO[action], revisionIncrement: false };
    case TransitionAction.DELIVER:
      if (override)
        return { ok: true, to: TO[action], revisionIncrement: false, reworkSource: null };
      if (!ctx.deliveryReleased) return fail('DELIVERY_NOT_RELEASED', notReleasedMessage(ctx));
      if (
        ctx.aiReviewRequired &&
        ((ctx.aiReviewStatus !== 'DONE' && ctx.aiReviewStatus !== 'WAIVED') || ctx.aiReviewStale)
      )
        return fail(
          'AI_REVIEW_REQUIRED',
          aiReviewBlockMessage(ctx.aiReviewStatus, ctx.aiReviewErrorCode, ctx.aiReviewStale),
        );
      if (!ctx.hasSubmissionForRevision)
        return fail('SUBMISSION_REQUIRED', 'Para entregar, envie o arquivo da revisão atual.');
      return { ok: true, to: TO[action], revisionIncrement: false, reworkSource: null };
    case TransitionAction.REJECT:
    case TransitionAction.CLIENT_RETURN:
      if (!input.rejectionCategoryId || !input.reason?.trim())
        return fail('REJECTION_REASON_REQUIRED', 'Toda reprovação precisa de categoria e motivo.');
      return {
        ok: true,
        to: TO[action],
        revisionIncrement: true,
        reworkSource:
          action === TransitionAction.REJECT ? ReworkSource.INTERNAL : ReworkSource.CLIENT,
      };
    default:
      return { ok: true, to: TO[action], revisionIncrement: false };
  }
}

/** Kanban: the action a drag from one column to another means (null = not a valid move). */
export function actionForMove(from: ActivityState, to: ActivityState): TransitionAction | null {
  for (const action of Object.values(TransitionAction)) {
    if (FROM[action].includes(from) && TO[action] === to) return action;
  }
  return null;
}

/** Board column names (mirrored in front/src/features/projects/types.ts), used in e-mails. */
export const BOARD_LABEL: Record<ActivityState, string> = {
  BLOCKED: 'Aguardando liberação',
  TODO: 'A fazer',
  IN_PROGRESS: 'Em andamento',
  DELIVERED: 'Entregue',
  IN_REVIEW: 'Em revisão',
  APPROVED: 'Aprovado',
  SENT_TO_CLIENT: 'Enviado ao cliente',
  CLIENT_APPROVED: 'Aprovado pelo cliente',
  PRE_COMPLETED: 'Já concluída',
  NOT_APPLICABLE: 'Não se aplica',
};

/** The forward actions, in the order the work goes (rejections and returns are not moves). */
const FORWARD: TransitionAction[] = [
  TransitionAction.START,
  TransitionAction.DELIVER,
  TransitionAction.START_REVIEW,
  TransitionAction.APPROVE,
  TransitionAction.SEND_TO_CLIENT,
  TransitionAction.CLIENT_APPROVE,
];

/**
 * Admin move on the board: the forward actions that take a card from `from` to `to` (shortest
 * path, so Entregue → Aprovado approves without a review step). `[]` = Aguardando liberação →
 * A fazer, which is the manual release. null = not a forward move.
 */
export function movePath(from: ActivityState, to: ActivityState): TransitionAction[] | null {
  if (from === ActivityState.BLOCKED && to === ActivityState.TODO) return [];
  const queue: { state: ActivityState; path: TransitionAction[] }[] = [{ state: from, path: [] }];
  const seen = new Set<ActivityState>([from]);
  while (queue.length) {
    const { state, path } = queue.shift()!;
    for (const action of FORWARD) {
      if (!FROM[action].includes(state) || seen.has(TO[action])) continue;
      const next = [...path, action];
      if (TO[action] === to) return next;
      seen.add(TO[action]);
      queue.push({ state: TO[action], path: next });
    }
  }
  return null;
}

/**
 * Columns an admin may drop a card on in the executor's place. Work that someone must do (start,
 * deliver) needs an executor assigned: the move is told to that executor.
 */
export function availableMoves(ctx: TransitionContext, actor: Actor): ActivityState[] {
  if (!actor.isAdmin) return [];
  return STATE_ORDER.filter((to) => {
    const path = movePath(ctx.state, to);
    if (!path) return false;
    const needsExecutor = path.some(
      (a) => a === TransitionAction.START || a === TransitionAction.DELIVER,
    );
    return !needsExecutor || ctx.partnerId !== null;
  });
}

/** Actions available to `actor` right now (used for buttons and allowed drop targets). */
export function availableActions(ctx: TransitionContext, actor: Actor): TransitionAction[] {
  return Object.values(TransitionAction).filter((action) => {
    const res = evaluateTransition(action, ctx, actor, { rejectionCategoryId: 'x', reason: 'x' });
    // DELIVER stays listed while it waits for the file (the upload flow) or the AI pre-review: the
    // screen shows it disabled with the explanation, and the server still refuses it.
    return (
      res.ok ||
      (action === TransitionAction.DELIVER &&
        (res.code === 'SUBMISSION_REQUIRED' || res.code === 'AI_REVIEW_REQUIRED'))
    );
  });
}

/** Revision label: REV00, REV01… */
export function revisionLabel(revision: number): string {
  return `REV${String(revision).padStart(2, '0')}`;
}

/** Standard file name: <SITE>_<DELIVERABLE>_REVnn.<ext> */
export function standardFileName(
  siteCode: string,
  deliverableCode: string,
  revision: number,
  ext: string,
) {
  const clean = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toUpperCase();
  const extension = ext.replace(/^\./, '').toLowerCase();
  return `${clean(siteCode)}_${clean(deliverableCode)}_${revisionLabel(revision)}${extension ? `.${extension}` : ''}`;
}
