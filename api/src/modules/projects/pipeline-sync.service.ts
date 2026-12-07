import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { addBusinessDaysSql } from '../activities/activity.sql';

/**
 * Keeps activities consistent with the project pipeline and derives what is automatic:
 *  - one activity per (site, project deliverable), created BLOCKED;
 *  - BLOCKED ⇄ TODO from the predecessor and the project's dependency trigger;
 *  - SLA clock start (available_at) once the activity is A fazer and the input package is ready;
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

    // 1. Missing activities (new sites or a deliverable added to the pipeline). A new activity
    //    inherits the partner already assigned to the site, if any.
    await manager.query(
      `INSERT INTO activities (project_id, site_id, project_deliverable_id, deliverable_type_id, state, partner_id, created_by)
       SELECT s.project_id, s.id, pd.id, pd.deliverable_type_id, 'BLOCKED', (
                SELECT a2.partner_id FROM activities a2
                 WHERE a2.site_id = s.id AND a2.deleted_at IS NULL AND a2.partner_id IS NOT NULL
                 ORDER BY a2.created_at LIMIT 1), $2
         FROM sites s
         JOIN project_deliverables pd ON pd.project_id = s.project_id
        WHERE s.id = ANY($1) AND s.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM activities a
                           WHERE a.site_id = s.id AND a.project_deliverable_id = pd.id AND a.deleted_at IS NULL)`,
      [siteIds, actorId],
    );

    // 2. BLOCKED ⇄ TODO, recording the automatic transition in the history.
    await manager.query(
      `WITH ordered AS (
         SELECT a.id, a.state::text AS state, p.dependency_trigger::text AS trig,
                LAG(a.state::text) OVER (PARTITION BY a.site_id ORDER BY pd.position) AS prev_state
           FROM activities a
           JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
           JOIN projects p ON p.id = a.project_id
          WHERE a.site_id = ANY($1) AND a.deleted_at IS NULL
       ), target AS (
         SELECT id, state AS old_state,
                CASE WHEN prev_state IS NULL THEN 'TODO'
                     WHEN trig = 'INTERNAL_APPROVAL' AND prev_state IN ('APPROVED','SENT_TO_CLIENT','CLIENT_APPROVED') THEN 'TODO'
                     WHEN trig = 'CLIENT_APPROVAL' AND prev_state = 'CLIENT_APPROVED' THEN 'TODO'
                     ELSE 'BLOCKED' END AS new_state
           FROM ordered WHERE state IN ('BLOCKED','TODO')
       ), changed AS (
         UPDATE activities a
            SET state = t.new_state::activity_state,
                available_at = CASE WHEN t.new_state = 'BLOCKED' THEN NULL ELSE a.available_at END,
                sla_due_date = CASE WHEN t.new_state = 'BLOCKED' THEN NULL ELSE a.sla_due_date END,
                planned_date = CASE WHEN t.new_state = 'BLOCKED' AND a.planned_date = a.sla_due_date THEN NULL
                                    ELSE a.planned_date END,
                updated_at = now()
           FROM target t
          WHERE a.id = t.id AND t.old_state <> t.new_state
         RETURNING a.id, a.project_id, a.site_id, a.partner_id, a.revision, t.old_state, t.new_state
       )
       INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, from_state, to_state, revision, action, created_by)
       SELECT id, project_id, site_id, partner_id, 'STATE', old_state::activity_event_from_state,
              new_state::activity_event_to_state, revision, 'AUTO', $2
         FROM changed`,
      [siteIds, actorId],
    );

    // 3. SLA clock start: deadline = available date + SLA business days; the planned date defaults to it.
    await manager.query(
      `WITH started AS (
         SELECT a.id, ${addBusinessDaysSql(`(now() AT TIME ZONE 'America/Sao_Paulo')::date`, 'pd.sla_business_days')} AS due
           FROM activities a
           JOIN sites s ON s.id = a.site_id
           JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
          WHERE a.site_id = ANY($1) AND a.deleted_at IS NULL
            AND a.state = 'TODO' AND a.available_at IS NULL AND s.input_package_ready_at IS NOT NULL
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
                       WHEN bool_and(a.state = 'CLIENT_APPROVED') THEN 'CLIENT_APPROVED'
                       WHEN bool_and(a.state IN ('SENT_TO_CLIENT','CLIENT_APPROVED')) THEN 'SENT_TO_CLIENT'
                       WHEN (array_agg(a.state::text ORDER BY pd.position))[1] IN ('BLOCKED','TODO') THEN 'PACKAGE_READY'
                       ELSE 'DELIV:' || (array_agg(a.project_deliverable_id::text ORDER BY pd.position)
                                         FILTER (WHERE a.state NOT IN ('SENT_TO_CLIENT','CLIENT_APPROVED')))[1]
                  END AS stage
             FROM sites s
             LEFT JOIN activities a ON a.site_id = s.id AND a.deleted_at IS NULL
             LEFT JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
            WHERE s.id = ANY($1)
            GROUP BY s.id
         ) x
        WHERE s.id = x.id AND s.stage IS DISTINCT FROM x.stage`,
      [siteIds],
    );
  }
}
