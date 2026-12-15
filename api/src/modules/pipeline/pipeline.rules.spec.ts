import {
  actionForMove,
  ActivityState as S,
  Actor,
  availableActions,
  availableMoves,
  awaitsClient,
  evaluateTransition,
  movePath,
  predecessorSatisfied,
  revisionLabel,
  ReworkSource,
  standardFileName,
  TransitionAction as A,
  TransitionContext,
} from './pipeline.rules';

const admin: Actor = { isAdmin: true, canReview: true, partnerId: null };
const partner: Actor = { isAdmin: false, canReview: false, partnerId: 'p1' };
const otherPartner: Actor = { isAdmin: false, canReview: false, partnerId: 'p2' };
const reviewer: Actor = { isAdmin: false, canReview: true, partnerId: null };

function ctx(over: Partial<TransitionContext> = {}): TransitionContext {
  return {
    state: S.TODO,
    deliverableName: 'PPI',
    partnerId: 'p1',
    inputPackageReady: true,
    predecessor: { name: 'Pré-Solução', state: S.APPROVED },
    dependencyTrigger: 'INTERNAL_APPROVAL',
    hasSubmissionForRevision: false,
    deliveryReleased: true,
    aiReviewRequired: false,
    aiReviewStatus: null,
    ...over,
  };
}

describe('pipeline rules', () => {
  describe('dependency between deliverables', () => {
    it('a blocked step can be started early (parallel work)', () => {
      for (const pred of [S.TODO, S.IN_PROGRESS, S.DELIVERED, S.IN_REVIEW]) {
        const res = evaluateTransition(
          A.START,
          ctx({
            state: S.BLOCKED,
            predecessor: { name: 'Pré-Solução', state: pred },
            deliveryReleased: false,
          }),
          partner,
        );
        expect(res).toMatchObject({ ok: true, to: S.IN_PROGRESS });
      }
    });

    it('cannot be delivered before the delivery is released, with an explanation', () => {
      const res = evaluateTransition(
        A.DELIVER,
        ctx({
          state: S.IN_PROGRESS,
          hasSubmissionForRevision: true,
          deliveryReleased: false,
          predecessor: { name: 'Pré-Solução', state: S.IN_PROGRESS },
        }),
        partner,
      );
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('DELIVERY_NOT_RELEASED');
        expect(res.message).toContain('Pré-Solução');
        expect(res.message).toContain('aprovado(a) internamente');
      }
    });

    it('a step done before Rollup satisfies the next one; skipped steps accept no action', () => {
      expect(predecessorSatisfied(S.PRE_COMPLETED, 'CLIENT_APPROVAL')).toBe(true);
      for (const state of [S.PRE_COMPLETED, S.NOT_APPLICABLE])
        expect(availableActions(ctx({ state }), admin)).toEqual([]);
    });

    it('trigger is configurable: internal approval or client approval', () => {
      expect(predecessorSatisfied(S.APPROVED, 'INTERNAL_APPROVAL')).toBe(true);
      expect(predecessorSatisfied(S.SENT_TO_CLIENT, 'INTERNAL_APPROVAL')).toBe(true);
      expect(predecessorSatisfied(S.APPROVED, 'CLIENT_APPROVAL')).toBe(false);
      expect(predecessorSatisfied(S.SENT_TO_CLIENT, 'CLIENT_APPROVAL')).toBe(false);
      expect(predecessorSatisfied(S.CLIENT_APPROVED, 'CLIENT_APPROVAL')).toBe(true);
      expect(predecessorSatisfied(null, 'CLIENT_APPROVAL')).toBe(true);
    });
  });

  describe('start', () => {
    it('requires the input package', () => {
      expect(evaluateTransition(A.START, ctx({ inputPackageReady: false }), admin)).toMatchObject({
        ok: false,
        code: 'INPUT_PACKAGE_NOT_READY',
      });
    });

    it('requires an assigned partner', () => {
      expect(evaluateTransition(A.START, ctx({ partnerId: null }), admin)).toMatchObject({
        ok: false,
        code: 'PARTNER_NOT_ASSIGNED',
      });
    });

    it('the assigned partner may start; another partner may not', () => {
      expect(evaluateTransition(A.START, ctx(), partner)).toMatchObject({
        ok: true,
        to: S.IN_PROGRESS,
      });
      expect(evaluateTransition(A.START, ctx(), otherPartner)).toMatchObject({
        ok: false,
        code: 'TRANSITION_FORBIDDEN',
      });
    });
  });

  describe('deliver', () => {
    it('requires a submission for the current revision', () => {
      expect(evaluateTransition(A.DELIVER, ctx({ state: S.IN_PROGRESS }), partner)).toMatchObject({
        ok: false,
        code: 'SUBMISSION_REQUIRED',
      });
      expect(
        evaluateTransition(
          A.DELIVER,
          ctx({ state: S.IN_PROGRESS, hasSubmissionForRevision: true }),
          partner,
        ),
      ).toMatchObject({ ok: true, to: S.DELIVERED, reworkSource: null });
    });
  });

  describe('review', () => {
    it('partners can never approve or reject', () => {
      for (const action of [A.APPROVE, A.REJECT, A.START_REVIEW]) {
        expect(evaluateTransition(action, ctx({ state: S.DELIVERED }), partner)).toMatchObject({
          ok: false,
          code: 'TRANSITION_FORBIDDEN',
        });
      }
    });

    it('a future internal reviewer can approve, but not send to the client', () => {
      expect(evaluateTransition(A.APPROVE, ctx({ state: S.IN_REVIEW }), reviewer)).toMatchObject({
        ok: true,
      });
      expect(
        evaluateTransition(A.SEND_TO_CLIENT, ctx({ state: S.APPROVED }), reviewer),
      ).toMatchObject({
        ok: false,
        code: 'TRANSITION_FORBIDDEN',
      });
    });

    it('every rejection needs category and reason, and returns to Em execução with revision +1', () => {
      expect(
        evaluateTransition(A.REJECT, ctx({ state: S.IN_REVIEW }), admin, { reason: 'x' }),
      ).toMatchObject({
        ok: false,
        code: 'REJECTION_REASON_REQUIRED',
      });
      expect(
        evaluateTransition(A.REJECT, ctx({ state: S.IN_REVIEW }), admin, {
          rejectionCategoryId: 'c',
          reason: '  ',
        }),
      ).toMatchObject({ ok: false, code: 'REJECTION_REASON_REQUIRED' });
      expect(
        evaluateTransition(A.REJECT, ctx({ state: S.IN_REVIEW }), admin, {
          rejectionCategoryId: 'c',
          reason: 'Falta aterramento',
        }),
      ).toEqual({
        ok: true,
        to: S.IN_PROGRESS,
        revisionIncrement: true,
        reworkSource: ReworkSource.INTERNAL,
      });
    });
  });

  describe('client', () => {
    it('only the admin registers sending and the client answer', () => {
      expect(
        evaluateTransition(A.SEND_TO_CLIENT, ctx({ state: S.APPROVED }), partner),
      ).toMatchObject({ ok: false });
      expect(evaluateTransition(A.SEND_TO_CLIENT, ctx({ state: S.APPROVED }), admin)).toMatchObject(
        {
          ok: true,
          to: S.SENT_TO_CLIENT,
        },
      );
      expect(
        evaluateTransition(A.CLIENT_APPROVE, ctx({ state: S.SENT_TO_CLIENT }), admin),
      ).toMatchObject({
        ok: true,
        to: S.CLIENT_APPROVED,
      });
    });

    it('client return goes back to Em execução with revision +1', () => {
      expect(
        evaluateTransition(A.CLIENT_RETURN, ctx({ state: S.SENT_TO_CLIENT }), admin, {
          rejectionCategoryId: 'c',
          reason: 'Ponderação do cliente',
        }),
      ).toEqual({
        ok: true,
        to: S.IN_PROGRESS,
        revisionIncrement: true,
        reworkSource: ReworkSource.CLIENT,
      });
    });
  });

  describe('invalid moves', () => {
    it('refuses skipping steps', () => {
      expect(
        evaluateTransition(A.SEND_TO_CLIENT, ctx({ state: S.IN_PROGRESS }), admin),
      ).toMatchObject({
        ok: false,
        code: 'TRANSITION_NOT_ALLOWED',
      });
      expect(evaluateTransition(A.APPROVE, ctx({ state: S.TODO }), admin)).toMatchObject({
        ok: false,
        code: 'TRANSITION_NOT_ALLOWED',
      });
    });

    it('maps kanban drags to actions', () => {
      expect(actionForMove(S.TODO, S.IN_PROGRESS)).toBe(A.START);
      expect(actionForMove(S.IN_REVIEW, S.IN_PROGRESS)).toBe(A.REJECT);
      expect(actionForMove(S.SENT_TO_CLIENT, S.IN_PROGRESS)).toBe(A.CLIENT_RETURN);
      expect(actionForMove(S.TODO, S.APPROVED)).toBeNull();
      expect(actionForMove(S.BLOCKED, S.IN_PROGRESS)).toBe(A.START);
      expect(actionForMove(S.BLOCKED, S.DELIVERED)).toBeNull();
    });

    it('partners only get start / deliver / recall', () => {
      expect(availableActions(ctx(), partner)).toEqual([A.START]);
      expect(availableActions(ctx({ state: S.IN_PROGRESS }), partner)).toEqual([A.DELIVER]);
      expect(availableActions(ctx({ state: S.DELIVERED }), partner)).toEqual([A.RECALL]);
      expect(availableActions(ctx({ state: S.IN_REVIEW }), partner)).toEqual([]);
      expect(availableActions(ctx({ state: S.DELIVERED }), admin)).toEqual([
        A.START_REVIEW,
        A.APPROVE,
        A.REJECT,
      ]);
    });
  });

  describe('recall (executor takes a delivery back)', () => {
    it('the executor takes an unreviewed delivery back to Em execução, same revision', () => {
      expect(evaluateTransition(A.RECALL, ctx({ state: S.DELIVERED }), partner)).toEqual({
        ok: true,
        to: S.IN_PROGRESS,
        revisionIncrement: false,
      });
    });

    it('not once the review started, nor after a decision', () => {
      for (const state of [S.IN_REVIEW, S.APPROVED, S.IN_PROGRESS, S.SENT_TO_CLIENT]) {
        expect(evaluateTransition(A.RECALL, ctx({ state }), partner)).toMatchObject({
          ok: false,
          code: 'TRANSITION_NOT_ALLOWED',
        });
      }
    });

    it('only the assigned executor (not another one, not the admin)', () => {
      for (const actor of [otherPartner, admin, reviewer]) {
        expect(evaluateTransition(A.RECALL, ctx({ state: S.DELIVERED }), actor)).toMatchObject({
          ok: false,
          code: 'TRANSITION_FORBIDDEN',
        });
      }
    });

    it('an admin drag Entregue → Em andamento is still a rejection', () => {
      expect(actionForMove(S.DELIVERED, S.IN_PROGRESS)).toBe(A.REJECT);
    });
  });

  describe('AI pre-review gate', () => {
    const inProgress = (over: Partial<TransitionContext> = {}) =>
      ctx({ state: S.IN_PROGRESS, hasSubmissionForRevision: true, ...over });

    it('after a recall, a swapped analysed file asks for the pre-review again', () => {
      const stale = inProgress({
        aiReviewRequired: true,
        aiReviewStatus: 'DONE',
        aiReviewStale: true,
      });
      expect(evaluateTransition(A.DELIVER, stale, partner)).toMatchObject({
        ok: false,
        code: 'AI_REVIEW_REQUIRED',
        message: expect.stringContaining('trocou o arquivo analisado'),
      });
      expect(availableActions(stale, partner)).toEqual([A.DELIVER]);
      expect(
        evaluateTransition(A.DELIVER, { ...stale, aiReviewStale: false }, partner),
      ).toMatchObject({ ok: true });
    });

    it.each([null, 'QUEUED', 'PROCESSING', 'FAILED'] as const)(
      'blocks DELIVER while the AI review is %s',
      (aiReviewStatus) => {
        for (const actor of [partner, admin]) {
          expect(
            evaluateTransition(
              A.DELIVER,
              inProgress({ aiReviewRequired: true, aiReviewStatus }),
              actor,
            ),
          ).toMatchObject({ ok: false, code: 'AI_REVIEW_REQUIRED' });
        }
      },
    );

    it('uses a specific message when the AI review failed', () => {
      const res = evaluateTransition(
        A.DELIVER,
        inProgress({ aiReviewRequired: true, aiReviewStatus: 'FAILED' }),
        partner,
      );
      expect(res).toMatchObject({
        message: 'A pré-revisão da IA falhou. Aguarde a equipe Rollup liberar a entrega.',
      });
      const pending = evaluateTransition(
        A.DELIVER,
        inProgress({ aiReviewRequired: true, aiReviewStatus: null }),
        partner,
      );
      expect(pending).toMatchObject({
        message: 'Antes de entregar, peça a pré-revisão da IA e aguarde o resultado.',
      });
    });

    it.each(['DONE', 'WAIVED'] as const)('allows DELIVER when the AI review is %s', (status) => {
      expect(
        evaluateTransition(
          A.DELIVER,
          inProgress({ aiReviewRequired: true, aiReviewStatus: status }),
          partner,
        ),
      ).toMatchObject({ ok: true });
    });

    it('allows DELIVER when the AI review is not required', () => {
      expect(
        evaluateTransition(
          A.DELIVER,
          inProgress({ aiReviewRequired: false, aiReviewStatus: null }),
          partner,
        ),
      ).toMatchObject({ ok: true });
    });

    it('still lists DELIVER while the gate is pending (shown disabled), but refuses it', () => {
      for (const aiReviewStatus of [null, 'QUEUED', 'PROCESSING', 'FAILED'] as const) {
        const pending = inProgress({ aiReviewRequired: true, aiReviewStatus });
        for (const actor of [partner, admin]) {
          expect(availableActions(pending, actor)).toContain(A.DELIVER);
          expect(evaluateTransition(A.DELIVER, pending, actor)).toMatchObject({
            ok: false,
            code: 'AI_REVIEW_REQUIRED',
          });
        }
      }
      // Neither listed for someone who may not deliver at all.
      const pending = inProgress({ aiReviewRequired: true, aiReviewStatus: null });
      expect(availableActions(pending, otherPartner)).not.toContain(A.DELIVER);
      expect(availableActions({ ...pending, deliveryReleased: false }, partner)).not.toContain(
        A.DELIVER,
      );
    });

    it('an unreadable file: the executor is told to upload another file and ask again', () => {
      const res = evaluateTransition(
        A.DELIVER,
        inProgress({
          aiReviewRequired: true,
          aiReviewStatus: 'FAILED',
          aiReviewErrorCode: 'FILE_UNREADABLE',
        }),
        partner,
      );
      expect(res).toMatchObject({
        code: 'AI_REVIEW_REQUIRED',
        message:
          'A pré-revisão da IA não conseguiu ler o arquivo. Envie outro arquivo e peça a pré-revisão de novo.',
      });
      for (const aiReviewErrorCode of ['AI_ERROR', 'INTERNAL', 'TIMEOUT'])
        expect(
          evaluateTransition(
            A.DELIVER,
            inProgress({ aiReviewRequired: true, aiReviewStatus: 'FAILED', aiReviewErrorCode }),
            partner,
          ),
        ).toMatchObject({
          message: 'A pré-revisão da IA falhou. Aguarde a equipe Rollup liberar a entrega.',
        });
    });

    it('checks release first, then the AI review, then the submission', () => {
      const base = {
        state: S.IN_PROGRESS,
        aiReviewRequired: true,
        aiReviewStatus: null,
      } as const;
      expect(
        evaluateTransition(A.DELIVER, ctx({ ...base, deliveryReleased: false }), partner),
      ).toMatchObject({ code: 'DELIVERY_NOT_RELEASED' });
      expect(
        evaluateTransition(A.DELIVER, ctx({ ...base, hasSubmissionForRevision: false }), partner),
      ).toMatchObject({ code: 'AI_REVIEW_REQUIRED' });
      expect(
        evaluateTransition(
          A.DELIVER,
          ctx({ ...base, aiReviewStatus: 'DONE', hasSubmissionForRevision: false }),
          partner,
        ),
      ).toMatchObject({ code: 'SUBMISSION_REQUIRED' });
    });
  });

  describe("admin moves the card in the executor's place (board)", () => {
    it('finds the forward path between two columns', () => {
      expect(movePath(S.BLOCKED, S.TODO)).toEqual([]);
      expect(movePath(S.TODO, S.IN_PROGRESS)).toEqual([A.START]);
      expect(movePath(S.TODO, S.DELIVERED)).toEqual([A.START, A.DELIVER]);
      expect(movePath(S.DELIVERED, S.APPROVED)).toEqual([A.APPROVE]);
      expect(movePath(S.BLOCKED, S.CLIENT_APPROVED)).toEqual([
        A.START,
        A.DELIVER,
        A.APPROVE,
        A.SEND_TO_CLIENT,
        A.CLIENT_APPROVE,
      ]);
    });

    it('never moves backwards or to the same column', () => {
      expect(movePath(S.APPROVED, S.IN_PROGRESS)).toBeNull();
      expect(movePath(S.DELIVERED, S.TODO)).toBeNull();
      expect(movePath(S.TODO, S.TODO)).toBeNull();
      expect(movePath(S.TODO, S.BLOCKED)).toBeNull();
    });

    it('waives the executor-side requirements only for an admin override', () => {
      const waiting = ctx({
        state: S.IN_PROGRESS,
        deliveryReleased: false,
        aiReviewRequired: true,
        hasSubmissionForRevision: false,
      });
      expect(evaluateTransition(A.DELIVER, waiting, admin)).toMatchObject({ ok: false });
      expect(evaluateTransition(A.DELIVER, waiting, admin, { override: true })).toMatchObject({
        ok: true,
        to: S.DELIVERED,
      });
      expect(evaluateTransition(A.DELIVER, waiting, partner, { override: true })).toMatchObject({
        ok: false,
      });
      const noPackage = ctx({ inputPackageReady: false });
      expect(evaluateTransition(A.START, noPackage, admin, { override: true })).toMatchObject({
        ok: true,
      });
      // The executor is never waived: someone must be told and paid.
      expect(
        evaluateTransition(A.START, ctx({ partnerId: null }), admin, { override: true }),
      ).toMatchObject({ code: 'PARTNER_NOT_ASSIGNED' });
    });

    it('lists the columns an admin may drop on', () => {
      expect(availableMoves(ctx({ state: S.TODO }), admin)).toEqual([
        S.ON_HOLD,
        S.IN_PROGRESS,
        S.DELIVERED,
        S.IN_REVIEW,
        S.APPROVED,
        S.SENT_TO_CLIENT,
        S.CLIENT_APPROVED,
      ]);
      // Without an executor only the release (A fazer) is possible.
      expect(availableMoves(ctx({ state: S.BLOCKED, partnerId: null }), admin)).toEqual([S.TODO]);
      expect(availableMoves(ctx({ state: S.APPROVED, partnerId: null }), admin)).toEqual([
        S.SENT_TO_CLIENT,
        S.CLIENT_APPROVED,
      ]);
      expect(availableMoves(ctx(), partner)).toEqual([]);
      expect(availableMoves(ctx(), reviewer)).toEqual([]);
    });

    it('sets a card aside from A fazer only, and on hold it moves on as from A fazer', () => {
      expect(movePath(S.TODO, S.ON_HOLD)).toEqual([]);
      expect(movePath(S.ON_HOLD, S.TODO)).toEqual([]);
      expect(movePath(S.ON_HOLD, S.DELIVERED)).toEqual([A.START, A.DELIVER]);
      expect(movePath(S.ON_HOLD, S.ON_HOLD)).toBeNull();
      expect(movePath(S.BLOCKED, S.ON_HOLD)).toBeNull();
      expect(movePath(S.IN_PROGRESS, S.ON_HOLD)).toBeNull();
      // Even with no executor the admin may take it in and out.
      expect(availableMoves(ctx({ state: S.ON_HOLD, partnerId: null }), admin)).toEqual([S.TODO]);
      // Nobody starts it while on hold.
      expect(availableActions(ctx({ state: S.ON_HOLD }), partner)).toEqual([]);
      expect(availableActions(ctx({ state: S.ON_HOLD }), admin)).toEqual([]);
    });
  });

  describe('project that waits for the client approval', () => {
    const waiting = (over: Partial<TransitionContext> = {}) =>
      ctx({
        state: S.BLOCKED,
        dependencyTrigger: 'CLIENT_APPROVAL',
        deliveryReleased: false,
        predecessor: { name: 'Pré-Solução', state: S.SENT_TO_CLIENT },
        ...over,
      });

    it('nobody starts the next step early, nor moves it out of Aguardando liberação', () => {
      for (const actor of [partner, admin])
        expect(evaluateTransition(A.START, waiting(), actor, { override: true })).toMatchObject({
          ok: false,
          code: 'ACTIVITY_BLOCKED',
          message: 'PPI só é liberado(a) depois que o cliente aprovar Pré-Solução deste site.',
        });
      expect(availableActions(waiting(), partner)).toEqual([]);
      expect(availableMoves(waiting(), admin)).toEqual([]);
    });

    it('a step already in progress stays there, but is not delivered in the executor place', () => {
      const started = waiting({ state: S.IN_PROGRESS });
      expect(availableMoves(started, admin)).toEqual([]);
      expect(evaluateTransition(A.DELIVER, started, admin, { override: true })).toMatchObject({
        code: 'ACTIVITY_BLOCKED',
      });
    });

    it('is over once released or when the previous step was done before Rollup', () => {
      expect(awaitsClient(waiting())).toBe(true);
      expect(awaitsClient(waiting({ deliveryReleased: true }))).toBe(false);
      expect(
        awaitsClient(waiting({ predecessor: { name: 'Pré-Solução', state: S.PRE_COMPLETED } })),
      ).toBe(false);
      expect(awaitsClient(waiting({ dependencyTrigger: 'INTERNAL_APPROVAL' }))).toBe(false);
    });
  });

  it('names files with the standard pattern', () => {
    expect(revisionLabel(0)).toBe('REV00');
    expect(revisionLabel(12)).toBe('REV12');
    expect(standardFileName('SPO-Água Branca', 'PRE-SOLUCAO', 1, '.XLSX')).toBe(
      'SPO-AGUA-BRANCA_PRE-SOLUCAO_REV01.xlsx',
    );
  });
});
