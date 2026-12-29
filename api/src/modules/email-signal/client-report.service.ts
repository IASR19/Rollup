import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { ConflictException, ResourceNotFoundException } from '../../common/exceptions';
import { ClsUser } from '../../common/types/cls-user';
import { localDateOf, todaySaoPaulo } from '../../shared/helpers/business-days';
import { withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import {
  activityLabel,
  reportBody,
  reportFileName,
  ReportRow,
  reportSubject,
  technologiesFrom,
} from './client-report.rules';
import { ClientReportBatchDto, ClientReportTasksDto } from './dto/email-signal.dto';
import { buildEml } from './email-signal.rules';
import { EmailTemplatesService } from './email-templates.service';

interface Row {
  id: string;
  sent_at: Date | null;
  site_code: string;
  client_code: string | null;
  city: string | null;
  uf: string | null;
  target: string | null;
  document_code: string;
  pmo_scope: unknown;
  kind: string | null;
  sent_date: string;
  send_number: number;
}

/** A task waiting for a report: with the client now, and this send of it in no report. */
const PENDING = `a.deleted_at IS NULL AND a.state = 'SENT_TO_CLIENT'
          AND NOT EXISTS (SELECT 1 FROM client_report_items i
                           WHERE i.activity_id = a.id AND i.sent_at IS NOT DISTINCT FROM a.sent_at)`;

/**
 * "Reporte diário" to the client (decisions I114, I136): what was sent to the client and not reported
 * yet, whatever the day. A report records its tasks and the draft, so the next one brings only what is
 * new and a past one is downloaded exactly as it was made; what is not reported adds up.
 */
@Injectable()
export class ClientReportService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly templates: EmailTemplatesService,
    private readonly audit: AuditService,
  ) {}

  async overview(projectId: string) {
    await this.projectName(projectId);
    const pending = await this.rows(this.ds.manager, projectId);
    const reports: { id: string; created_at: Date; initial: boolean; count: number }[] =
      await this.ds.query(
        `SELECT r.id, r.created_at, r.eml IS NULL AS initial,
                (SELECT COUNT(*) FROM client_report_items i WHERE i.report_id = r.id)::int AS count
           FROM client_reports r
          WHERE r.project_id = $1 ORDER BY r.created_at DESC LIMIT 100`,
        [projectId],
      );
    return {
      pending: pending.map((r) => ({
        id: r.id,
        siteCode: r.site_code,
        activity: activityLabel(r.document_code),
        sentAt: r.sent_at,
      })),
      reports: reports.map((r) => ({
        id: r.id,
        reportedAt: r.created_at,
        initial: r.initial,
        count: r.count,
      })),
    };
  }

  async preview(dto: ClientReportTasksDto) {
    const { count, to, cc, subject, html } = await this.message(this.ds.manager, dto);
    return { count, to, cc, subject, html };
  }

  /** The draft of a report already made, as it was generated. */
  async eml(q: ClientReportBatchDto) {
    const rows: { eml: string; created_at: Date }[] = await this.ds.query(
      `SELECT eml, created_at FROM client_reports
        WHERE id = $1 AND project_id = $2 AND eml IS NOT NULL`,
      [q.reportId, q.projectId],
    );
    if (!rows[0]) throw new ResourceNotFoundException('Reporte');
    return { fileName: reportFileName(localDateOf(rows[0].created_at)), content: rows[0].eml };
  }

  /** All or nothing: a task reported by someone else, or returned meanwhile, refuses the report. */
  async mark(dto: ClientReportTasksDto, user: ClsUser) {
    return withTransaction(this.ds, async (manager) => {
      // Locked first, read after: two people reporting the same task wait for each other here, and
      // the second one already sees the first one's report.
      await manager.query(
        `SELECT id FROM activities WHERE project_id = $1 AND id = ANY($2::uuid[])
          ORDER BY id FOR UPDATE`,
        [dto.projectId, dto.activityIds],
      );
      const message = await this.message(manager, dto);
      if (message.count !== dto.activityIds.length)
        throw new ConflictException(
          CommonErrorCodes.CONFLICT,
          'Alguma dessas atividades já foi reportada ou saiu de Enviado ao cliente. Confira a lista atualizada.',
        );
      const [report]: { id: string; created_at: Date }[] = await manager.query(
        `INSERT INTO client_reports (project_id, eml, created_by) VALUES ($1, $2, $3)
         RETURNING id, created_at`,
        [dto.projectId, buildEml(message), user.id],
      );
      await manager.query(
        `INSERT INTO client_report_items (report_id, activity_id, sent_at)
         SELECT $1, id, sent_at FROM activities WHERE id = ANY($2::uuid[])`,
        [report.id, dto.activityIds],
      );
      await this.audit.record(
        'client_report.mark',
        'project',
        dto.projectId,
        { reportId: report.id, activityIds: dto.activityIds },
        manager,
      );
      return { id: report.id, reportedAt: report.created_at, count: message.count };
    });
  }

  async undo(dto: ClientReportBatchDto) {
    return withTransaction(this.ds, async (manager) => {
      const items: { activity_id: string }[] = await manager.query(
        `SELECT i.activity_id FROM client_report_items i
           JOIN client_reports r ON r.id = i.report_id
          WHERE r.id = $1 AND r.project_id = $2`,
        [dto.reportId, dto.projectId],
      );
      const [deleted]: [{ id: string }[], number] = await manager.query(
        `DELETE FROM client_reports WHERE id = $1 AND project_id = $2 RETURNING id`,
        [dto.reportId, dto.projectId],
      );
      if (!deleted.length) throw new ResourceNotFoundException('Reporte');
      await this.audit.record(
        'client_report.undo',
        'project',
        dto.projectId,
        { reportId: dto.reportId, activityIds: items.map((i) => i.activity_id) },
        manager,
      );
      return { count: items.length };
    });
  }

  private async projectName(projectId: string): Promise<string> {
    const projects: { name: string }[] = await this.ds.query(
      `SELECT name FROM projects WHERE id = $1 AND deleted_at IS NULL`,
      [projectId],
    );
    if (!projects[0]) throw new ResourceNotFoundException('Projeto');
    return projects[0].name;
  }

  private async message(manager: EntityManager, { projectId, activityIds }: ClientReportTasksDto) {
    const projeto = await this.projectName(projectId);
    // The day the report is made, not the day of the sends (each row has its own).
    const date = todaySaoPaulo();
    const rows: ReportRow[] = (await this.rows(manager, projectId, activityIds)).map((r) => ({
      siteCode: r.site_code,
      clientCode: r.client_code,
      city: r.city,
      uf: r.uf,
      target: r.target,
      documentCode: r.document_code,
      kind: r.kind,
      technologies: technologiesFrom(r.pmo_scope),
      sentDate: r.sent_date,
      sendNumber: r.send_number,
    }));
    // The project's report template: recipients, copy, text and columns (decision I115).
    const template = await this.templates.reportTemplate(projectId);
    // Sent to the client itself: the project's real name (the nickname hides it from executors).
    const vars = { projeto, date, rows };
    const body = reportBody(template, vars);
    return {
      count: rows.length,
      to: template.to,
      cc: template.cc,
      subject: reportSubject(template, vars),
      html: body.html,
      text: body.text,
    };
  }

  /**
   * The pending tasks (all, or only the chosen ones). Grouped by the site's goal (meta), in month
   * order (all of February, then March…; no goal last), then by activity in the order of the
   * project pipeline (WRs, then PPIs, then BOQs…) and site code. The send number counts the
   * client's returns only: an internal rejection bumps the revision but never reached the client.
   */
  private rows(manager: EntityManager, projectId: string, activityIds?: string[]): Promise<Row[]> {
    return manager.query(
      `SELECT a.id, a.sent_at, s.site_code, s.client_code, s.city, s.uf,
              COALESCE(t.month, pmo.meta_month) AS target, dt.code AS document_code,
              pmo.scope AS pmo_scope, pmo.kind,
              to_char(a.sent_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS sent_date,
              (SELECT COUNT(*) FROM activity_events e
                WHERE e.activity_id = a.id AND e.action = 'CLIENT_RETURN')::int + 1 AS send_number
         FROM activities a
         JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
         JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
         LEFT JOIN targets t ON t.id = s.target_id
         LEFT JOIN LATERAL (
              SELECT p.scope, p.kind, p.meta_month FROM pmo_site_links l
                JOIN pmo_sites p ON p.id = l.pmo_site_id AND p.deleted_at IS NULL
               WHERE l.site_id = s.id AND l.project_id = s.project_id AND l.deleted_at IS NULL
               ORDER BY l.synced_at DESC LIMIT 1) pmo ON true
        WHERE a.project_id = $1
          AND ${PENDING} AND ($2::uuid[] IS NULL OR a.id = ANY($2::uuid[]))
        ORDER BY COALESCE(t.month, pmo.meta_month) NULLS LAST, pd.position, s.site_code`,
      [projectId, activityIds ?? null],
    );
  }
}
