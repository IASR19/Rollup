import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { ResourceNotFoundException, ValidationException } from '../../common/exceptions';
import { dueDateSql, OPEN_STATES_SQL } from '../activities/activity.sql';
import { SignalQuery } from './dto/email-signal.dto';
import {
  buildEml,
  emlFileName,
  renderBody,
  renderSubject,
  SignalRow,
  workTypeFrom,
} from './email-signal.rules';
import { EmailTemplatesService } from './email-templates.service';

interface Row {
  project_id: string;
  project_name: string;
  nickname: string;
  executor: string;
  site_code: string;
  client_code: string | null;
  site_name: string | null;
  city: string | null;
  uf: string | null;
  target: string | null;
  document: string;
  scope: string | null;
  scope_detail: string | null;
  pmo_scope: unknown;
  deadline: string | null;
  price_cents: number;
}

/** "Sinalizar via e-mail": one executor's demand rendered with the project's template. */
@Injectable()
export class EmailSignalService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly templates: EmailTemplatesService,
  ) {}

  async preview(q: SignalQuery) {
    const m = await this.message(q);
    return {
      to: m.to,
      cc: m.cc,
      subject: m.subject,
      html: m.html,
      count: m.count,
      executor: m.executor,
      missingRecipient: m.to.length === 0,
      // A document of this demand without a value: the e-mail says "a definir".
      missingPrice: m.missingPrice,
    };
  }

  async eml(q: SignalQuery) {
    const m = await this.message(q);
    return { fileName: m.fileName, content: buildEml(m) };
  }

  private async message(q: SignalQuery) {
    if (!q.activityIds === !q.siteIds)
      throw new ValidationException(
        { activityIds: ['Informe as tarefas ou os sites.'] },
        'Informe as tarefas ou os sites.',
      );
    const rows = await this.rows(q);
    if (!rows.length) throw new ResourceNotFoundException('Tarefa desse executor');
    if (new Set(rows.map((r) => r.project_id)).size > 1)
      throw new ValidationException(
        { activityIds: ['As tarefas são de projetos diferentes.'] },
        'As tarefas são de projetos diferentes: sinalize um projeto por vez.',
      );

    const first = rows[0];
    const template = await this.templates.template(first.project_id);
    const signalRows: SignalRow[] = rows.map((r) => ({
      siteCode: r.site_code,
      clientCode: r.client_code,
      siteName: r.site_name,
      city: r.city,
      uf: r.uf,
      target: r.target,
      document: r.document,
      scope: r.scope,
      workType: workTypeFrom(r.pmo_scope, r.scope_detail),
      deadline: r.deadline,
      priceCents: r.price_cents,
    }));
    const prices: { document: string; priceCents: number }[] = await this.ds.query(
      `SELECT dt.name AS document, pd.price_cents AS "priceCents"
         FROM project_deliverables pd JOIN deliverable_types dt ON dt.id = pd.deliverable_type_id
        WHERE pd.project_id = $1 AND pd.deleted_at IS NULL
        ORDER BY pd.position`,
      [first.project_id],
    );
    const vars = {
      projeto: first.project_name,
      codinome: first.nickname,
      executor: first.executor,
      rows: signalRows,
      prices,
    };
    const to: string[] = (
      await this.ds.query(
        `SELECT u.email FROM users u
          WHERE u.partner_id = $1 AND u.active AND u.deleted_at IS NULL
          ORDER BY u.email`,
        [q.partnerId],
      )
    ).map((u: { email: string }) => u.email);
    const body = renderBody(template.body, vars, template.columns);
    return {
      to,
      cc: template.cc,
      subject: renderSubject(template.subject, vars),
      html: body.html,
      text: body.text,
      count: rows.length,
      executor: first.executor,
      fileName: emlFileName(signalRows),
      missingPrice: signalRows.some((r) => r.priceCents <= 0),
    };
  }

  /** Only this executor's tasks among the ones asked for (never another executor's demand). */
  private rows(q: SignalQuery): Promise<Row[]> {
    const params: unknown[] = [q.partnerId];
    const where = ['a.partner_id = $1', 'a.deleted_at IS NULL'];
    if (q.activityIds) {
      params.push(q.activityIds);
      where.push(`a.id = ANY($${params.length}::uuid[])`);
    } else {
      params.push(q.siteIds);
      where.push(`a.site_id = ANY($${params.length}::uuid[])`);
      // By site (bulk assign): only the open tasks, the ones that assignment changes; finished
      // work is not part of the new demand.
      where.push(`a.state IN ${OPEN_STATES_SQL}`);
      if (q.projectDeliverableId) {
        params.push(q.projectDeliverableId);
        where.push(`a.project_deliverable_id = $${params.length}`);
      }
    }
    // A confidential project goes out under its nickname: the e-mail is read by the executor.
    return this.ds.query(
      `SELECT pr.id AS project_id, pa.name AS executor, pr.nickname,
              CASE WHEN pr.confidential THEN pr.nickname ELSE pr.name END AS project_name,
              s.site_code, s.client_code, s.name AS site_name, s.city, s.uf, t.month AS target,
              dt.name AS document, sc.name AS scope, s.scope_detail, ps.scope AS pmo_scope,
              to_char(${dueDateSql()}, 'YYYY-MM-DD') AS deadline, pd.price_cents
         FROM activities a
         JOIN projects pr ON pr.id = a.project_id
         JOIN partners pa ON pa.id = a.partner_id
         JOIN sites s ON s.id = a.site_id AND s.deleted_at IS NULL
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
         JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
         LEFT JOIN scopes sc ON sc.id = s.scope_id
         LEFT JOIN targets t ON t.id = s.target_id
         LEFT JOIN LATERAL (
              SELECT p.scope FROM pmo_site_links l JOIN pmo_sites p ON p.id = l.pmo_site_id
               WHERE l.site_id = s.id AND l.deleted_at IS NULL AND p.deleted_at IS NULL
               ORDER BY l.created_at DESC LIMIT 1) ps ON true
        WHERE ${where.join(' AND ')}
        ORDER BY s.site_code, pd.position`,
      params,
    );
  }
}
