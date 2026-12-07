/**
 * Pipeline rules — the single source of truth for deliverable state transitions.
 * Pure functions (no database): services load the context, ask here, then persist.
 *
 *   Bloqueado → A fazer → Em execução → Entregue pelo parceiro → Em revisão interna
 *     → Reprovado (volta para Em execução, revisão +1)
 *     → Aprovado internamente → Enviado ao cliente
 *     → Devolvido pelo cliente (volta para Em execução, revisão +1)
 *     → Aprovado pelo cliente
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
];

export const STATE_LABEL: Record<ActivityState, string> = {
  BLOCKED: 'Bloqueado',
  TODO: 'A fazer',
  IN_PROGRESS: 'Em execução',
  DELIVERED: 'Entregue pelo parceiro',
  IN_REVIEW: 'Em revisão interna',
  APPROVED: 'Aprovado internamente',
  SENT_TO_CLIENT: 'Enviado ao cliente',
  CLIENT_APPROVED: 'Aprovado pelo cliente',
};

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
};

export type DependencyTriggerValue = 'INTERNAL_APPROVAL' | 'CLIENT_APPROVAL';

/** Who is acting, as far as the rules care. */
export interface Actor {
  /** Admin-level operations (send to client, register the client's answer). */
  isAdmin: boolean;
  /** May approve / reject submissions (admin today; a future internal reviewer). */
  canReview: boolean;
  /** Partner company of the actor (partner users), null otherwise. */
  partnerId: string | null;
}

export interface TransitionContext {
  state: ActivityState;
  deliverableName: string;
  /** Partner company assigned to the activity. */
  partnerId: string | null;
  inputPackageReady: boolean;
  /** Previous deliverable of the same site (null for the first one). */
  predecessor: { name: string; state: ActivityState } | null;
  dependencyTrigger: DependencyTriggerValue;
  /** A submission (file) exists for the current revision. */
  hasSubmissionForRevision: boolean;
}

export interface TransitionInput {
  rejectionCategoryId?: string | null;
  reason?: string | null;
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
  | 'REJECTION_REASON_REQUIRED';

/** Whether the predecessor has reached the point that unblocks the next deliverable. */
export function predecessorSatisfied(
  predecessorState: ActivityState | null,
  trigger: DependencyTriggerValue,
): boolean {
  if (predecessorState === null) return true;
  if (trigger === 'CLIENT_APPROVAL') return predecessorState === ActivityState.CLIENT_APPROVED;
  return DONE_STATES.includes(predecessorState);
}

const FROM: Record<TransitionAction, ActivityState[]> = {
  START: [ActivityState.TODO],
  DELIVER: [ActivityState.IN_PROGRESS],
  START_REVIEW: [ActivityState.DELIVERED],
  APPROVE: [ActivityState.DELIVERED, ActivityState.IN_REVIEW],
  REJECT: [ActivityState.DELIVERED, ActivityState.IN_REVIEW],
  SEND_TO_CLIENT: [ActivityState.APPROVED],
  CLIENT_APPROVE: [ActivityState.SENT_TO_CLIENT],
  CLIENT_RETURN: [ActivityState.SENT_TO_CLIENT],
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
};

function fail(code: TransitionErrorCode, message: string): TransitionResult {
  return { ok: false, code, message };
}

function blockedMessage(ctx: TransitionContext): string {
  const pred = ctx.predecessor?.name ?? 'o documento anterior';
  const when =
    ctx.dependencyTrigger === 'CLIENT_APPROVAL'
      ? 'aprovado(a) pelo cliente'
      : 'aprovado(a) internamente';
  return `${ctx.deliverableName} está bloqueado(a): ${pred} deste site ainda não foi ${when}.`;
}

/** Decides whether `actor` may apply `action` in `ctx`. */
export function evaluateTransition(
  action: TransitionAction,
  ctx: TransitionContext,
  actor: Actor,
  input: TransitionInput = {},
): TransitionResult {
  const ownsActivity = actor.partnerId !== null && actor.partnerId === ctx.partnerId;

  // Who may perform each action.
  switch (action) {
    case TransitionAction.START:
    case TransitionAction.DELIVER:
      if (!actor.isAdmin && !ownsActivity)
        return fail('TRANSITION_FORBIDDEN', 'Esta atividade não está atribuída à sua empresa.');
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
    default:
      if (!actor.isAdmin)
        return fail(
          'TRANSITION_FORBIDDEN',
          'Somente o administrador registra o envio e a resposta do cliente.',
        );
  }

  if (ctx.state === ActivityState.BLOCKED) return fail('ACTIVITY_BLOCKED', blockedMessage(ctx));

  if (!FROM[action].includes(ctx.state)) {
    return fail(
      'TRANSITION_NOT_ALLOWED',
      `Não é possível "${ACTION_LABEL[action].toLowerCase()}" uma atividade em "${STATE_LABEL[ctx.state]}".`,
    );
  }

  switch (action) {
    case TransitionAction.START:
      if (!ctx.partnerId)
        return fail('PARTNER_NOT_ASSIGNED', 'Atribua um parceiro antes de iniciar a atividade.');
      if (!ctx.inputPackageReady)
        return fail(
          'INPUT_PACKAGE_NOT_READY',
          'O pacote de entrada deste site ainda não foi marcado como pronto.',
        );
      if (ctx.predecessor && !predecessorSatisfied(ctx.predecessor.state, ctx.dependencyTrigger))
        return fail('ACTIVITY_BLOCKED', blockedMessage(ctx));
      return { ok: true, to: TO[action], revisionIncrement: false };
    case TransitionAction.DELIVER:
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

/** Actions available to `actor` right now (used for buttons and allowed drop targets). */
export function availableActions(ctx: TransitionContext, actor: Actor): TransitionAction[] {
  return Object.values(TransitionAction).filter((action) => {
    const res = evaluateTransition(action, ctx, actor, { rejectionCategoryId: 'x', reason: 'x' });
    // Submission requirement is satisfied by the upload flow itself.
    return res.ok || (res.code === 'SUBMISSION_REQUIRED' && action === TransitionAction.DELIVER);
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
