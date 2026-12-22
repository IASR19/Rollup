import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { addBusinessDaysSql, predecessorLateralSql } from '../activities/activity.sql';

/**
 * Keeps activities consistent with the project pipeline and derives what is automatic:
 *  - one activity per (site, project deliverable), created BLOCKED;
 *  - automatic delivery release from the step each one waits for (the previous one, or the one
 *    before its parallel group) and the project's dependency trigger;
 *  - BLOCKED ⇄ TODO from the release (a released step the admin put on hold stays there);
 *  - SLA clock start (available_at) once released and the input package is ready;
 *  - the cached site stage used by filters, the funnel and the dashboards.
 * Always runs inside the caller's transaction, in set-based SQL (imports of thousands of sites).
 */
@Injectable()
export class PipelineSyncService {
  async syncProject(manager: EntityManager, projectId: string) {
    const rows: { id: string }[] = await manager.query(
      `SELECT id FROM sites WHERE project_id = $1 AND deleted_at IS NULL`,
      [projectId],
    );
    await this.syncSites(
      manager,
      rows.map((r) => r.id),
    );
  }

  async syncSites(manager: EntityManager, siteIds: string[], actorId: string | null = null) {
    if (!siteIds.length) return;

    // 1. Missing activities (new sites or a deliverable added to the pipeline). Tasks are created
    //    without an executor and assigned later (each step may go to a different person).
    //    A task deleted by the admin counts as existing (tombstone), so it never comes back.
    await manager.query(
      `INSERT INTO activities (project_id, site_id, project_deliverable_id, deliverable_type_id, state, created_by)
       SELECT s.project_id, s.id, pd.id, pd.deliverable_type_id, 'BLOCKED', $2
         FROM sites s
         JOIN project_deliverables pd ON pd.project_id = s.project_id
        WHERE s.id = ANY($1) AND s.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM activities a
                           WHERE a.site_id = s.id AND a.project_deliverable_id = pd.id)`,
      [siteIds, actorId],
    );

    // 2a. Automatic delivery release: the step it waits for (the previous one in this site's flow —
    //     steps marked "não se aplica" are skipped —, or the one before its parallel group, e.g.
    //     PPI and BOQ both behind the Pré-Solução) reached the project's trigger, or was done before
    //     Rollup. An automatic release of a step not started yet is undone if that step goes back
    //     (e.g. returned by the client); manual releases and started steps keep theirs.
    await manager.query(
      `WITH ordered AS (
         SELECT a.id, a.state::text AS state, a.delivery_released_at, a.delivery_release_source,
                p.dependency_trigger::text AS trig, prev.state AS prev_state
           FROM activities a
           JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
           JOIN projects p ON p.id = a.project_id
           LEFT JOIN LATERAL (${predecessorLateralSql('a', 'pd')}) prev ON true
          WHERE a.site_id = ANY($1) AND a.deleted_at IS NULL AND a.state <> 'NOT_APPLICABLE'
       ), judged AS (
         SELECT *, (prev_state IS NULL OR prev_state = 'PRE_COMPLETED'
                    OR (trig = 'INTERNAL_APPROVAL' AND prev_state IN ('APPROVED','SENT_TO_CLIENT','CLIENT_APPROVED'))
                    OR (trig = 'CLIENT_APPROVAL' AND prev_state = 'CLIENT_APPROVED')) AS ok
           FROM ordered
       ), changed AS (
         UPDATE activities a
            SET delivery_released_at = CASE WHEN j.ok THEN now() END,
                delivery_release_source = CASE WHEN j.ok THEN 'AUTO' END,
                updated_at = now()
           FROM judged j
          WHERE a.id = j.id
            AND ((j.ok AND j.delivery_released_at IS NULL AND j.state <> 'PRE_COMPLETED')
                 OR (NOT j.ok AND j.delivery_release_source = 'AUTO' AND j.state IN ('BLOCKED','ON_HOLD','TODO')))
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, j.ok
       )
       INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, revision, action, created_by)
       SELECT id, project_id, site_id, partner_id, 'RELEASE', revision, 'AUTO', $2 FROM changed WHERE ok`,
      [siteIds, actorId],
    );

    // 2b. BLOCKED ⇄ TODO follows the release (a step started early stays Em execução, one on hold
    //     stays On hold while released).
    await manager.query(
      `WITH changed AS (
         UPDATE activities a
            SET state = CASE WHEN a.delivery_released_at IS NULL THEN 'BLOCKED'
                             WHEN o.old_state = 'ON_HOLD' THEN 'ON_HOLD' ELSE 'TODO' END::activity_state,
                board_column_id = NULL,
                available_at = CASE WHEN a.delivery_released_at IS NULL THEN NULL ELSE a.available_at END,
                sla_due_date = CASE WHEN a.delivery_released_at IS NULL THEN NULL ELSE a.sla_due_date END,
                planned_date = CASE WHEN a.delivery_released_at IS NULL AND a.planned_date = a.sla_due_date THEN NULL
                                    ELSE a.planned_date END,
                updated_at = now()
           FROM (SELECT id, state::text AS old_state FROM activities
                  WHERE site_id = ANY($1) AND deleted_at IS NULL AND state IN ('BLOCKED','ON_HOLD','TODO')) o
          WHERE a.id = o.id
            AND o.old_state <> CASE WHEN a.delivery_released_at IS NULL THEN 'BLOCKED'
                                    WHEN o.old_state = 'ON_HOLD' THEN 'ON_HOLD' ELSE 'TODO' END
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, o.old_state, a.state::text AS new_state
       )
       INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, from_state, to_state, revision, action, created_by)
       SELECT id, project_id, site_id, partner_id, 'STATE', old_state::activity_event_from_state,
              new_state::activity_event_to_state, revision, 'AUTO', $2
         FROM changed`,
      [siteIds, actorId],
    );

    // 3. SLA clock start once the delivery is released and the input package is ready (also for a
    //    step started early): deadline = that date + SLA business days; the planned date defaults to it.
    await manager.query(
      `WITH started AS (
         SELECT a.id, ${addBusinessDaysSql(`(now() AT TIME ZONE 'America/Sao_Paulo')::date`, 'pd.sla_business_days')} AS due
           FROM activities a
           JOIN sites s ON s.id = a.site_id
           JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
          WHERE a.site_id = ANY($1) AND a.deleted_at IS NULL
            AND a.state IN ('TODO','IN_PROGRESS') AND a.delivery_released_at IS NOT NULL
            AND a.available_at IS NULL AND s.input_package_ready_at IS NOT NULL
       )
       UPDATE activities a
          SET available_at = now(), sla_due_date = st.due, planned_date = COALESCE(a.planned_date, st.due)
         FROM started st
        WHERE a.id = st.id`,
      [siteIds],
    );

    // 4. Cached site stage.
    await this.refreshStages(manager, siteIds);
  }

  async refreshStages(manager: EntityManager, siteIds: string[]) {
    if (!siteIds.length) return;
    await manager.query(
      `UPDATE sites s SET stage = x.stage
         FROM (
           SELECT s.id,
                  CASE WHEN s.input_package_ready_at IS NULL THEN 'DEMAND'
                       WHEN COUNT(a.id) = 0 THEN 'PACKAGE_READY'
                       WHEN bool_and(a.state IN ('CLIENT_APPROVED','PRE_COMPLETED')) THEN 'CLIENT_APPROVED'
                       WHEN bool_and(a.state IN ('SENT_TO_CLIENT','CLIENT_APPROVED','PRE_COMPLETED')) THEN 'SENT_TO_CLIENT'
                       WHEN (array_agg(a.state::text ORDER BY pd.position)
                               FILTER (WHERE a.state <> 'PRE_COMPLETED'))[1] IN ('BLOCKED','ON_HOLD','TODO') THEN 'PACKAGE_READY'
                       ELSE 'DELIV:' || (array_agg(a.project_deliverable_id::text ORDER BY pd.position)
                                         FILTER (WHERE a.state NOT IN ('SENT_TO_CLIENT','CLIENT_APPROVED','PRE_COMPLETED')))[1]
                  END AS stage
             FROM sites s
             LEFT JOIN activities a ON a.site_id = s.id AND a.deleted_at IS NULL AND a.state <> 'NOT_APPLICABLE'
             LEFT JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
            WHERE s.id = ANY($1)
            GROUP BY s.id
         ) x
        WHERE s.id = x.id AND s.stage IS DISTINCT FROM x.stage`,
      [siteIds],
    );
  }
}
