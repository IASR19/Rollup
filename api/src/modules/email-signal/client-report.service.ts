import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { ResourceNotFoundException } from '../../common/exceptions';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import {
  reportBody,
  reportFileName,
  ReportRow,
  reportSubject,
  technologiesFrom,
} from './client-report.rules';
import { ClientReportQuery } from './dto/email-signal.dto';
import { buildEml } from './email-signal.rules';
import { EmailTemplatesService } from './email-templates.service';

interface Row {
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

/**
 * "Reporte diário" to the client (decision I114): what was sent to the client on one day, so a
 * report never repeats the documents still waiting for the client's answer from earlier days.
 */
@Injectable()
export class ClientReportService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly templates: EmailTemplatesService,
  ) {}

  async preview(q: ClientReportQuery) {
    const m = await this.message(q);
    return {
      date: m.date,
      count: m.count,
      to: m.to,
      cc: m.cc,
      subject: m.subject,
      html: m.html,
    };
  }

  async eml(q: ClientReportQuery) {
    const m = await this.message(q);
    if (!m.count) throw new ResourceNotFoundException('Tarefa enviada ao cliente nesse dia');
    return { fileName: reportFileName(m.date), content: buildEml(m) };
  }

  private async message(q: ClientReportQuery) {
    const projects: { name: string }[] = await this.ds.query(
      `SELECT name FROM projects WHERE id = $1 AND deleted_at IS NULL`,
      [q.projectId],
    );
    if (!projects[0]) throw new ResourceNotFoundException('Projeto');
    const date = q.date ?? todaySaoPaulo();
    const rows: ReportRow[] = (await this.rows(q.projectId, date)).map((r) => ({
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
    const template = await this.templates.reportTemplate(q.projectId);
    // Sent to the client itself: the project's real name (the nickname hides it from executors).
    const vars = { projeto: projects[0].name, date, rows };
    const body = reportBody(template, vars);
    return {
      date,
      count: rows.length,
      to: template.to,
      cc: template.cc,
      subject: reportSubject(template, vars),
      html: body.html,
      text: body.text,
    };
  }

  /**
   * Tasks sent to the client on `date` (São Paulo) and not returned since: a document the client
   * sent back the same day is back in progress and stays out. Grouped by the site's goal (meta), in
   * month order (all of February, then March…; no goal last), then by activity in the order of the
   * project pipeline (WRs, then PPIs, then BOQs…) and site code. The send number counts the client's
   * returns only: an internal rejection bumps the revision but never reached the client.
   */
  private rows(projectId: string, date: string): Promise<Row[]> {
    return this.ds.query(
      `SELECT s.site_code, s.client_code, s.city, s.uf,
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
        WHERE a.project_id = $1 AND a.deleted_at IS NULL
          AND a.state IN ('SENT_TO_CLIENT', 'CLIENT_APPROVED')
          AND (a.sent_at AT TIME ZONE 'America/Sao_Paulo')::date = $2::date
        ORDER BY COALESCE(t.month, pmo.meta_month) NULLS LAST, pd.position, s.site_code`,
      [projectId, date],
    );
  }
}
