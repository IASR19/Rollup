import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException } from '../../common/exceptions';
import { NotificationsService, Outbox } from '../notifications/notifications.service';

/** States in which the company responsible for an activity may still be changed. */
const REASSIGNABLE = `('BLOCKED','TODO','IN_PROGRESS')`;

export interface PlanningScope {
  siteIds: string[];
  /** Limit to one deliverable of the pipeline (null = every deliverable of the sites). */
  projectDeliverableId?: string | null;
}

/**
 * Admin planning over many activities at once (assignment and planned dates), with history.
 * Runs inside the caller's transaction, set-based.
 */
@Injectable()
export class ActivityPlanningService {
  constructor(private readonly notifications: NotificationsService) {}

  async assignPartner(
    manager: EntityManager,
    scope: PlanningScope,
    partnerId: string | null,
    actorId: string | null,
    outbox?: Outbox,
  ) {
    if (partnerId) {
      const rows: { active: boolean }[] = await manager.query(
        `SELECT active FROM partners WHERE id = $1 AND deleted_at IS NULL`,
        [partnerId],
      );
      if (!rows.length)
        throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Parceiro não encontrado.');
      if (!rows[0].active)
        throw new BusinessException(
          CommonErrorCodes.PARTNER_INACTIVE,
          'Este parceiro está inativo.',
        );
    }
    const [updated, total] = await Promise.all([
      manager.query(
        `WITH before AS (
           SELECT id, partner_id FROM activities
            WHERE site_id = ANY($1) AND deleted_at IS NULL
              AND ($2::uuid IS NULL OR project_deliverable_id = $2)
              AND state IN ${REASSIGNABLE}
              AND partner_id IS DISTINCT FROM $3::uuid
            FOR UPDATE
         ), changed AS (
           UPDATE activities a SET partner_id = $3, updated_at = now(), updated_by = $4
             FROM before b
            WHERE a.id = b.id
           RETURNING a.id, a.project_id, a.site_id, a.revision, b.partner_id AS previous
         )
         INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, data, created_by)
         SELECT id, project_id, site_id, $3, 'ASSIGN', revision, 'ASSIGN',
                jsonb_build_object('from', previous, 'to', $3::uuid), $4
           FROM changed
         RETURNING activity_id`,
        [scope.siteIds, scope.projectDeliverableId ?? null, partnerId, actorId],
      ),
      manager.query(
        `SELECT COUNT(*)::int AS n FROM activities
          WHERE site_id = ANY($1) AND deleted_at IS NULL AND ($2::uuid IS NULL OR project_deliverable_id = $2)`,
        [scope.siteIds, scope.projectDeliverableId ?? null],
      ),
    ]);
    const changed = (updated as unknown[]).length;
    if (partnerId && changed)
      await this.notifications.notifyPartner(
        manager,
        partnerId,
        {
          kind: 'ASSIGNED',
          title:
            changed === 1
              ? 'Nova atividade para sua empresa'
              : `${changed} novas atividades para sua empresa`,
          body: 'Confira os prazos e o pacote de entrada em Minhas atividades.',
          link: '/parceiro',
        },
        outbox,
      );
    const unchangedOrLocked: { n: number }[] = await manager.query(
      `SELECT COUNT(*)::int AS n FROM activities
        WHERE site_id = ANY($1) AND deleted_at IS NULL AND ($2::uuid IS NULL OR project_deliverable_id = $2)
          AND state NOT IN ${REASSIGNABLE}`,
      [scope.siteIds, scope.projectDeliverableId ?? null],
    );
    return { updated: changed, skipped: unchangedOrLocked[0]?.n ?? 0, total: total[0]?.n ?? 0 };
  }

  async setDates(
    manager: EntityManager,
    scope: PlanningScope,
    dates: { plannedDate?: string | null; replannedDate?: string | null },
    actorId: string | null,
  ) {
    const setPlanned = dates.plannedDate !== undefined;
    const setReplanned = dates.replannedDate !== undefined;
    if (!setPlanned && !setReplanned) return { updated: 0 };
    const rows: unknown[] = await manager.query(
      `WITH before AS (
         SELECT id, planned_date, replanned_date FROM activities
          WHERE site_id = ANY($1) AND deleted_at IS NULL AND ($2::uuid IS NULL OR project_deliverable_id = $2)
          FOR UPDATE
       ), changed AS (
         UPDATE activities a
            SET planned_date = CASE WHEN $3 THEN $4::date ELSE a.planned_date END,
                replanned_date = CASE WHEN $5 THEN $6::date ELSE a.replanned_date END,
                updated_at = now(), updated_by = $7
           FROM before b
          WHERE a.id = b.id
            AND (($3 AND a.planned_date IS DISTINCT FROM $4::date) OR ($5 AND a.replanned_date IS DISTINCT FROM $6::date))
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, b.planned_date AS old_planned,
                   b.replanned_date AS old_replanned, a.planned_date, a.replanned_date
       )
       INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, data, created_by)
       SELECT id, project_id, site_id, partner_id, 'DATES', revision, 'DATES',
              jsonb_build_object('planned', jsonb_build_array(old_planned, planned_date),
                                 'replanned', jsonb_build_array(old_replanned, replanned_date)), $7
         FROM changed
       RETURNING activity_id`,
      [
        scope.siteIds,
        scope.projectDeliverableId ?? null,
        setPlanned,
        dates.plannedDate ?? null,
        setReplanned,
        dates.replannedDate ?? null,
        actorId,
      ],
    );
    return { updated: rows.length };
  }
}
