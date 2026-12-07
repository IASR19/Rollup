import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { dueDateSql, overdueSql } from '../activities/activity.sql';
import { ProjectsService } from './projects.service';

const localDate = (column: string) =>
  `to_char(${column} AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')`;

/**
 * Raw material of the "Exportar para reunião" report: every site and activity of one project, as
 * plain facts. The front groups, filters and charts them. Executors are never named: an activity
 * only says whether someone is assigned.
 */
@Injectable()
export class MeetingReportService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly projects: ProjectsService,
  ) {}

  async build(projectId: string) {
    await this.projects.ensureExists(projectId);
    const today = todaySaoPaulo();
    const [sites, activities] = await Promise.all([
      this.ds.query<SiteRow[]>(
        `SELECT s.id, s.site_code, s.client_code, s.name, s.uf, s.city, s.target_id,
                pmo.stage AS pmo_stage, pmo.next_step AS pmo_next_step
           FROM sites s
           LEFT JOIN LATERAL (
             SELECT ps.stage, ps.next_step
               FROM pmo_site_links l
               JOIN pmo_sites ps ON ps.id = l.pmo_site_id AND ps.deleted_at IS NULL
              WHERE l.site_id = s.id AND l.project_id = s.project_id AND l.deleted_at IS NULL
              ORDER BY l.synced_at DESC
              LIMIT 1) pmo ON true
          WHERE s.project_id = $1 AND s.deleted_at IS NULL
          ORDER BY s.site_code`,
        [projectId],
      ),
      this.ds.query<ActivityRow[]>(
        `SELECT a.site_id, a.project_deliverable_id, a.state,
                (a.partner_id IS NOT NULL) AS has_executor,
                COALESCE(${overdueSql('$2')}, false) AS overdue,
                to_char(${dueDateSql()}, 'YYYY-MM-DD') AS due,
                to_char(a.forecast_date, 'YYYY-MM-DD') AS forecast,
                ${localDate('a.first_delivered_at')} AS delivered_at,
                ${localDate('a.sent_at')} AS sent_at,
                ${localDate('a.client_approved_at')} AS client_approved_at
           FROM activities a
           JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
          WHERE a.project_id = $1 AND a.deleted_at IS NULL`,
        [projectId, today],
      ),
    ]);
    return {
      today,
      sites: sites.map((s) => ({
        id: s.id,
        siteCode: s.site_code,
        clientCode: s.client_code,
        name: s.name,
        uf: s.uf,
        city: s.city,
        targetId: s.target_id,
        pmoStage: s.pmo_stage,
        pmoNextStep: s.pmo_next_step,
      })),
      activities: activities.map((a) => ({
        siteId: a.site_id,
        stepId: a.project_deliverable_id,
        state: a.state,
        hasExecutor: a.has_executor,
        overdue: a.overdue,
        due: a.due,
        forecast: a.forecast,
        deliveredAt: a.delivered_at,
        sentAt: a.sent_at,
        clientApprovedAt: a.client_approved_at,
      })),
    };
  }
}

interface SiteRow {
  id: string;
  site_code: string;
  client_code: string;
  name: string | null;
  uf: string;
  city: string | null;
  target_id: string | null;
  pmo_stage: string | null;
  pmo_next_step: string | null;
}

interface ActivityRow {
  site_id: string;
  project_deliverable_id: string;
  state: string;
  has_executor: boolean;
  overdue: boolean;
  due: string | null;
  forecast: string | null;
  delivered_at: string | null;
  sent_at: string | null;
  client_approved_at: string | null;
}
