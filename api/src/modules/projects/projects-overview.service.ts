import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { CLOSED_STATES_SQL, overdueSql } from '../activities/activity.sql';
import { EXECUTIVE_PROJECT, type ExecutiveProject } from '../pmo/pmo.rules';
import { stageLabel } from '../sites/sites.service';

type Counts = { project_id: string; n: number };

/**
 * The Visão geral of Rollup's projects: for each active project, its sites per stage (in the order
 * of its pipeline), the tasks that need someone, the PMTS of the PMO sheet waiting for our
 * Pré-Solução and the next goal. Aggregates only: no executor, no money.
 */
@Injectable()
export class ProjectsOverviewService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async build() {
    const today = todaySaoPaulo();
    const [projects, steps, stages, tasks, pmo, targets] = await Promise.all([
      this.ds.query<{ id: string; name: string; client_name: string }[]>(
        `SELECT id, name, client_name FROM projects WHERE deleted_at IS NULL AND active ORDER BY name`,
      ),
      this.ds.query<{ id: string; project_id: string; name: string }[]>(
        `SELECT pd.id, pd.project_id, dt.name
           FROM project_deliverables pd JOIN deliverable_types dt ON dt.id = pd.deliverable_type_id
          WHERE pd.deleted_at IS NULL ORDER BY pd.project_id, pd.position`,
      ),
      this.ds.query<(Counts & { stage: string })[]>(
        `SELECT project_id, stage, COUNT(*)::int AS n FROM sites WHERE deleted_at IS NULL GROUP BY 1, 2`,
      ),
      this.ds.query<
        { project_id: string; open: number; overdue: number; review: number; unassigned: number }[]
      >(
        `SELECT a.project_id,
                COUNT(*) FILTER (WHERE a.state NOT IN ${CLOSED_STATES_SQL})::int AS open,
                COUNT(*) FILTER (WHERE ${overdueSql('$1')})::int AS overdue,
                COUNT(*) FILTER (WHERE a.state IN ('DELIVERED', 'IN_REVIEW'))::int AS review,
                COUNT(*) FILTER (WHERE a.partner_id IS NULL AND a.delivery_released_at IS NOT NULL
                                   AND a.state NOT IN ${CLOSED_STATES_SQL} AND a.state <> 'BLOCKED')::int AS unassigned
           FROM activities a JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
          WHERE a.deleted_at IS NULL GROUP BY 1`,
        [today],
      ),
      // The PMTS of the latest sheet that are sites of the project (by the client's code), in the
      // Painel's cut like every other number of the sheet on this page.
      this.ds.query<(Counts & { next_step: string | null; executive_project: ExecutiveProject })[]>(
        `SELECT s.project_id, ps.next_step, ps.executive_project, COUNT(DISTINCT ps.id)::int AS n
           FROM sites s JOIN pmo_sites ps ON ps.pmts = s.client_code AND ps.deleted_at IS NULL
                                         AND ps.in_sheet AND ps.in_panel IS NOT FALSE
          WHERE s.deleted_at IS NULL GROUP BY 1, 2, 3`,
      ),
      // The nearest goal from this month on, and how many of its sites already went to the client.
      this.ds.query<(Counts & { month: string; sent: number })[]>(
        `SELECT DISTINCT ON (t.project_id) t.project_id, t.month,
                (SELECT COUNT(*) FROM sites s WHERE s.target_id = t.id AND s.deleted_at IS NULL)::int AS n,
                (SELECT COUNT(*) FROM sites s WHERE s.target_id = t.id AND s.deleted_at IS NULL
                    AND s.stage IN ('SENT_TO_CLIENT', 'CLIENT_APPROVED'))::int AS sent
           FROM targets t
          WHERE t.deleted_at IS NULL AND t.month >= $1
          ORDER BY t.project_id, t.month`,
        [today.slice(0, 7)],
      ),
    ]);

    const of = <T extends { project_id: string }>(rows: T[], id: string) =>
      rows.filter((r) => r.project_id === id);
    return {
      today,
      items: projects.map((p) => {
        const pipeline = of(steps, p.id);
        const names = new Map(pipeline.map((s) => [s.id, s.name]));
        const counts = new Map(of(stages, p.id).map((s) => [s.stage, s.n]));
        // Every stage of the project's flow in order, the empty ones too (the bar keeps its shape).
        const order = [
          'DEMAND',
          'PACKAGE_READY',
          ...pipeline.map((s) => `DELIV:${s.id}`),
          'SENT_TO_CLIENT',
          'CLIENT_APPROVED',
        ];
        const extra = [...counts.keys()].filter((k) => !order.includes(k));
        const sheet = of(pmo, p.id);
        const sum = (rows: { n: number }[]) => rows.reduce((t, r) => t + r.n, 0);
        const solution = sheet.filter((r) => r.next_step === 'SOLUTION');
        const t = tasks.find((r) => r.project_id === p.id);
        const target = targets.find((r) => r.project_id === p.id);
        return {
          id: p.id,
          name: p.name,
          clientName: p.client_name,
          siteCount: sum(of(stages, p.id)),
          stages: [...order, ...extra].map((key) => ({
            key,
            label: stageLabel(key, names),
            total: counts.get(key) ?? 0,
          })),
          tasks: {
            open: t?.open ?? 0,
            overdue: t?.overdue ?? 0,
            review: t?.review ?? 0,
            unassigned: t?.unassigned ?? 0,
          },
          pmo: {
            linked: sum(sheet),
            solution: Object.fromEntries(
              EXECUTIVE_PROJECT.map((st) => [
                st,
                sum(solution.filter((r) => r.executive_project === st)),
              ]),
            ) as Record<ExecutiveProject, number>,
            withClient: sum(sheet.filter((r) => r.next_step === 'SOLUTION_CLIENT')),
          },
          nextTarget: target ? { month: target.month, sites: target.n, sent: target.sent } : null,
        };
      }),
    };
  }
}
