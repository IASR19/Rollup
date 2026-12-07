import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/** Lightweight lists for filter controls. */
@Injectable()
export class LookupsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async get(includePartners: boolean) {
    const [projects, scopes, deliverableTypes, targets, ufs, regions, partners] = await Promise.all(
      [
        this.ds.query(
          `SELECT id, name, active FROM projects WHERE deleted_at IS NULL ORDER BY active DESC, name`,
        ),
        this.ds.query(`SELECT id, name FROM scopes WHERE deleted_at IS NULL ORDER BY name`),
        this.ds.query(
          `SELECT DISTINCT dt.id, dt.code, dt.name
           FROM deliverable_types dt
          WHERE dt.deleted_at IS NULL
          ORDER BY dt.name`,
        ),
        this.ds.query(
          `SELECT t.id, t.project_id AS "projectId", t.month FROM targets t
          WHERE t.deleted_at IS NULL ORDER BY t.month`,
        ),
        this.ds.query(`SELECT DISTINCT uf FROM sites WHERE deleted_at IS NULL ORDER BY uf`),
        this.ds.query(
          `SELECT DISTINCT region FROM sites WHERE deleted_at IS NULL AND region IS NOT NULL ORDER BY region`,
        ),
        includePartners
          ? this.ds.query(
              `SELECT id, name, active FROM partners WHERE deleted_at IS NULL ORDER BY name`,
            )
          : Promise.resolve(null),
      ],
    );
    const pipelines: { projectId: string; deliverableTypeId: string; position: number }[] =
      await this.ds.query(
        `SELECT project_id AS "projectId", deliverable_type_id AS "deliverableTypeId", position
         FROM project_deliverables ORDER BY project_id, position`,
      );
    return {
      projects,
      scopes,
      deliverableTypes,
      pipelines,
      targets,
      ufs: (ufs as { uf: string }[]).map((r) => r.uf),
      regions: (regions as { region: string }[]).map((r) => r.region),
      ...(partners ? { partners } : {}),
    };
  }
}
