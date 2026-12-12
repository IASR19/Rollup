import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException } from '../../common/exceptions';
import { TransitionAction } from '../pipeline/pipeline.rules';
import { ChecklistAnswer, Review, ReviewOutcome, ReviewStage } from './entities/review.entity';

/** Actions that are review decisions (each one writes a review row). */
export const DECISIONS: Partial<
  Record<TransitionAction, { stage: ReviewStage; outcome: ReviewOutcome }>
> = {
  [TransitionAction.APPROVE]: { stage: ReviewStage.INTERNAL, outcome: ReviewOutcome.APPROVED },
  [TransitionAction.REJECT]: { stage: ReviewStage.INTERNAL, outcome: ReviewOutcome.REJECTED },
  [TransitionAction.CLIENT_APPROVE]: { stage: ReviewStage.CLIENT, outcome: ReviewOutcome.APPROVED },
  [TransitionAction.CLIENT_RETURN]: { stage: ReviewStage.CLIENT, outcome: ReviewOutcome.REJECTED },
};

export interface DecisionContext {
  id: string;
  project_id: string;
  site_id: string;
  partner_id: string | null;
  deliverable_type_id: string;
  revision: number;
}

@Injectable()
export class ReviewsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** Active checklist items of the project for this kind of document, in order. */
  checklistFor(
    projectId: string,
    deliverableTypeId: string,
    manager: EntityManager = this.ds.manager,
  ) {
    return manager.query<{ id: string; label: string }[]>(
      `SELECT id, label FROM checklist_items
        WHERE project_id = $1 AND deliverable_type_id = $2 AND active = true AND deleted_at IS NULL
        ORDER BY position, label`,
      [projectId, deliverableTypeId],
    );
  }

  /**
   * Writes the review of a decision and links the reviewer's pending attachments to it.
   * Internal decisions must answer every checklist item; approving requires all of them met,
   * except when an admin moves the card on the board (`override`): no checklist is recorded.
   */
  async record(
    manager: EntityManager,
    a: DecisionContext,
    action: TransitionAction,
    input: {
      rejectionCategoryId?: string | null;
      reason?: string | null;
      checklist?: { itemId: string; ok: boolean }[];
      override?: boolean;
    },
    actorId: string,
  ) {
    const decision = DECISIONS[action];
    if (!decision) return null;
    let checklist: ChecklistAnswer[] | null = null;
    if (decision.stage === ReviewStage.INTERNAL && !input.override) {
      const items = await this.checklistFor(a.project_id, a.deliverable_type_id, manager);
      if (items.length) {
        const answers = new Map((input.checklist ?? []).map((c) => [c.itemId, c.ok]));
        const missing = items.filter((i) => !answers.has(i.id));
        if (missing.length)
          throw new BusinessException(
            CommonErrorCodes.CHECKLIST_INCOMPLETE,
            `Responda todos os itens do checklist (faltam ${missing.length}).`,
            { missing: missing.map((m) => m.id) },
          );
        checklist = items.map((i) => ({ itemId: i.id, label: i.label, ok: answers.get(i.id)! }));
        if (decision.outcome === ReviewOutcome.APPROVED && checklist.some((c) => !c.ok))
          throw new BusinessException(
            CommonErrorCodes.CHECKLIST_INCOMPLETE,
            'Há itens do checklist não atendidos. Para aprovar, todos precisam estar ok — ou reprove a entrega.',
          );
      }
    }
    const review = await manager.getRepository(Review).save(
      manager.getRepository(Review).create({
        activityId: a.id,
        projectId: a.project_id,
        siteId: a.site_id,
        partnerId: a.partner_id,
        deliverableTypeId: a.deliverable_type_id,
        revision: a.revision,
        stage: decision.stage,
        outcome: decision.outcome,
        rejectionCategoryId: input.rejectionCategoryId ?? null,
        reason: input.reason ?? null,
        checklist,
        createdBy: actorId,
      }),
    );
    await manager.query(
      `UPDATE files SET review_id = $2, updated_at = now()
        WHERE activity_id = $1 AND kind = 'REVIEW_ATTACHMENT' AND review_id IS NULL AND status = 'READY' AND deleted_at IS NULL`,
      [a.id, review.id],
    );
    return review;
  }

  /** Reviews of an activity, newest first, with their attachments. */
  async listFor(activityId: string, partnerView: boolean) {
    const rows: {
      id: string;
      revision: number;
      stage: ReviewStage;
      outcome: ReviewOutcome;
      reason: string | null;
      checklist: ChecklistAnswer[] | null;
      created_at: Date;
      category: string | null;
      user_name: string | null;
    }[] = await this.ds.query(
      `SELECT r.id, r.revision, r.stage, r.outcome, r.reason, r.checklist, r.created_at, rc.name AS category, u.name AS user_name
         FROM reviews r
         LEFT JOIN rejection_categories rc ON rc.id = r.rejection_category_id
         LEFT JOIN users u ON u.id = r.created_by
        WHERE r.activity_id = $1
        ORDER BY r.created_at DESC`,
      [activityId],
    );
    const files: {
      id: string;
      review_id: string;
      display_name: string;
      size_bytes: string;
      extension: string;
    }[] = rows.length
      ? await this.ds.query(
          `SELECT id, review_id, display_name, size_bytes, extension FROM files
            WHERE review_id = ANY($1) AND status = 'READY' AND deleted_at IS NULL ORDER BY uploaded_at`,
          [rows.map((r) => r.id)],
        )
      : [];
    return rows.map((r) => ({
      id: r.id,
      revision: r.revision,
      stage: r.stage,
      outcome: r.outcome,
      category: r.category,
      reason: r.reason,
      checklist: r.checklist,
      createdAt: r.created_at,
      reviewer: partnerView ? 'Equipe Rollup' : r.user_name,
      attachments: files
        .filter((f) => f.review_id === r.id)
        .map((f) => ({
          id: f.id,
          name: f.display_name,
          sizeBytes: Number(f.size_bytes),
          extension: f.extension,
        })),
    }));
  }
}
