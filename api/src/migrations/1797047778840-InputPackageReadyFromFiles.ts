import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Data only: a site that already has an input-package attachment (whole site or one task) counts
 * as package ready (I111), as a new upload now does. Same effects as "Marcar como pronto": the
 * SLA clock of released open steps starts today and the cached site stage is refreshed.
 * SQL copied from PipelineSyncService as it is today (a migration is a snapshot).
 */
export class InputPackageReadyFromFiles1797047778840 implements MigrationInterface {
  name = 'InputPackageReadyFromFiles1797047778840';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const rows: { id: string }[] = await queryRunner.query(
      `SELECT s.id FROM sites s
        WHERE s.input_package_ready_at IS NULL AND s.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM files f WHERE f.site_id = s.id AND f.kind = 'INPUT_PACKAGE'
                        AND f.status = 'READY' AND f.deleted_at IS NULL)`,
    );
    const ids = rows.map((r) => r.id);
    if (!ids.length) return;
    await queryRunner.query(
      `UPDATE sites SET input_package_ready_at = now(), updated_at = now() WHERE id = ANY($1)`,
      [ids],
    );
    // SLA clock: released open steps start today (+ SLA business days; weekends and holidays skipped).
    await queryRunner.query(
      `WITH started AS (
         SELECT a.id, (
           SELECT d::date FROM generate_series(
                    (now() AT TIME ZONE 'America/Sao_Paulo')::date + 1,
                    (now() AT TIME ZONE 'America/Sao_Paulo')::date + (3 * pd.sla_business_days + 40),
                    interval '1 day') AS g(d)
            WHERE extract(isodow FROM d) < 6 AND NOT EXISTS (SELECT 1 FROM holidays h WHERE h.date = d::date)
            ORDER BY d OFFSET GREATEST(pd.sla_business_days - 1, 0) LIMIT 1) AS due
           FROM activities a
           JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
          WHERE a.site_id = ANY($1) AND a.deleted_at IS NULL
            AND a.state IN ('TODO','IN_PROGRESS') AND a.delivery_released_at IS NOT NULL
            AND a.available_at IS NULL
       )
       UPDATE activities a
          SET available_at = now(), sla_due_date = st.due, planned_date = COALESCE(a.planned_date, st.due)
         FROM started st
        WHERE a.id = st.id`,
      [ids],
    );
    await queryRunner.query(
      `UPDATE sites s SET stage = x.stage
         FROM (
           SELECT s.id,
                  CASE WHEN COUNT(a.id) = 0 THEN 'PACKAGE_READY'
                       WHEN bool_and(a.state IN ('CLIENT_APPROVED','PRE_COMPLETED')) THEN 'CLIENT_APPROVED'
                       WHEN bool_and(a.state IN ('SENT_TO_CLIENT','CLIENT_APPROVED','PRE_COMPLETED')) THEN 'SENT_TO_CLIENT'
                       WHEN (array_agg(a.state::text ORDER BY pd.position)
                               FILTER (WHERE a.state <> 'PRE_COMPLETED'))[1] IN ('BLOCKED','TODO') THEN 'PACKAGE_READY'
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
      [ids],
    );
  }

  public async down(): Promise<void> {
    // Data correction: nothing to undo (a site can be marked pending again on the site page).
  }
}
