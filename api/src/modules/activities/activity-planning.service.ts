import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException } from '../../common/exceptions';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import { FLOW_EDITABLE_STATES, FlowStatus } from '../pipeline/pipeline.rules';
import { PipelineSyncService } from '../projects/pipeline-sync.service';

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
  constructor(
    private readonly notifications: NotificationsService,
    private readonly sync: PipelineSyncService,
  ) {}

  /** Activity ids of a scope (sites, optionally one step of the pipeline). */
  async activityIds(manager: EntityManager, scope: PlanningScope): Promise<string[]> {
    const rows: { id: string }[] = await manager.query(
      `SELECT id FROM activities WHERE site_id = ANY($1) AND deleted_at IS NULL
          AND ($2::uuid IS NULL OR project_deliverable_id = $2)`,
      [scope.siteIds, scope.projectDeliverableId ?? null],
    );
    return rows.map((r) => r.id);
  }

  /**
   * Manual delivery release (parallel work): steps not yet released and not delivered. The executor
   * is told in-app. Returns how many were released.
   */
  async release(manager: EntityManager, activityIds: string[], actorId: string) {
    if (!activityIds.length) return { updated: 0, skipped: 0 };
    const rows: {
      id: string;
      site_id: string;
      partner_id: string | null;
      site_code: string;
      name: string;
    }[] = await manager.query(
      `WITH upd AS (
           UPDATE activities a
              SET delivery_released_at = now(), delivery_release_source = 'MANUAL', updated_at = now(), updated_by = $2
            WHERE a.id = ANY($1) AND a.deleted_at IS NULL AND a.delivery_released_at IS NULL
              AND a.state IN ('BLOCKED','TODO','IN_PROGRESS')
           RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, a.deliverable_type_id
         ), ev AS (
           INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, created_by)
           SELECT id, project_id, site_id, partner_id, 'RELEASE', revision, 'MANUAL', $2 FROM upd
         )
         SELECT upd.id, upd.site_id, upd.partner_id, s.site_code, dt.name
           FROM upd JOIN sites s ON s.id = upd.site_id JOIN deliverable_types dt ON dt.id = upd.deliverable_type_id`,
      [activityIds, actorId],
    );
    const byPartner = new Map<string, typeof rows>();
    for (const r of rows)
      if (r.partner_id) byPartner.set(r.partner_id, [...(byPartner.get(r.partner_id) ?? []), r]);
    for (const [partnerId, list] of byPartner)
      await this.notifications.notifyPartner(manager, partnerId, {
        kind: 'RELEASED',
        title: list.length === 1 ? 'Entrega liberada' : `${list.length} entregas liberadas`,
        body:
          list.length === 1
            ? `${list[0].site_code} · ${list[0].name}: você já pode entregar.`
            : 'Você já pode entregar estes documentos.',
        link: list.length === 1 ? `/parceiro/atividades/${list[0].id}` : '/parceiro',
      });
    await this.sync.syncSites(manager, [...new Set(rows.map((r) => r.site_id))], actorId);
    return { updated: rows.length, skipped: activityIds.length - rows.length };
  }

  /**
   * Site flow: marks steps as done before Rollup or not applicable, or puts them back in the flow.
   * Only steps without any delivery change; the others are counted as skipped.
   */
  async applyFlow(
    manager: EntityManager,
    activityIds: string[],
    status: FlowStatus,
    actorId: string,
  ) {
    if (!activityIds.length) return { updated: 0, skipped: 0 };
    const target = status === 'ACTIVE' ? 'BLOCKED' : status;
    const editable = FLOW_EDITABLE_STATES.map((st) => `'${st}'`).join(',');
    const rows: { id: string; site_id: string }[] = await manager.query(
      `WITH cur AS (
         SELECT id, state::text AS old_state FROM activities
          WHERE id = ANY($1) AND deleted_at IS NULL AND first_delivered_at IS NULL
            AND state IN (${editable})
            AND (CASE WHEN $2 = 'BLOCKED' THEN state IN ('PRE_COMPLETED','NOT_APPLICABLE') ELSE state::text <> $2 END)
          FOR UPDATE
       ), upd AS (
         UPDATE activities a
            SET state = $2::activity_state,
                -- Leaving the flow stops every clock; back in the flow the release is recomputed.
                delivery_released_at = NULL, delivery_release_source = NULL,
                available_at = NULL, sla_due_date = NULL,
                planned_date = CASE WHEN a.planned_date = a.sla_due_date THEN NULL ELSE a.planned_date END,
                updated_at = now(), updated_by = $3
           FROM cur WHERE a.id = cur.id
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, cur.old_state
       ), ev AS (
         INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, from_state, to_state, revision, action, created_by)
         SELECT id, project_id, site_id, partner_id, 'FLOW', old_state::activity_event_from_state,
                $2::activity_event_to_state, revision, $4, $3 FROM upd
       )
       SELECT id, site_id FROM upd`,
      [activityIds, target, actorId, status],
    );
    await this.sync.syncSites(manager, [...new Set(rows.map((r) => r.site_id))], actorId);
    return { updated: rows.length, skipped: activityIds.length - rows.length };
  }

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
        throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Executor não encontrado.');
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
            changed === 1 ? 'Nova atividade para você' : `${changed} novas atividades para você`,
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
