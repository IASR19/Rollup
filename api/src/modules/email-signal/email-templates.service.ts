import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { ResourceNotFoundException } from '../../common/exceptions';
import { AuditService } from '../audit/audit.service';
import { EmailTemplateDto } from './dto/email-signal.dto';
import { DEFAULT_TEMPLATE, EMAIL_COLUMN_KEYS, EmailColumn } from './email-signal.rules';

export interface TemplateView {
  projectId: string;
  /** False while the project still uses the default template. */
  custom: boolean;
  subject: string;
  body: string;
  cc: string[];
  columns: EmailColumn[];
  /** The default template, for "Restaurar padrão" on the screen. */
  defaults: { subject: string; body: string; columns: EmailColumn[] };
}

const DEFAULTS = {
  subject: DEFAULT_TEMPLATE.subject,
  body: DEFAULT_TEMPLATE.body,
  columns: DEFAULT_TEMPLATE.columns,
};

/** Per-project e-mail templates (Controle de e-mail, superadmin only). */
@Injectable()
export class EmailTemplatesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const rows: { id: string; name: string; active: boolean; custom: boolean }[] =
      await this.ds.query(
        `SELECT p.id, p.name, p.active, (t.id IS NOT NULL) AS custom
           FROM projects p
           LEFT JOIN project_email_templates t ON t.project_id = p.id AND t.deleted_at IS NULL
          WHERE p.deleted_at IS NULL
          ORDER BY p.active DESC, p.name`,
      );
    return { items: rows };
  }

  /** The saved template, or the default one. */
  async get(projectId: string): Promise<TemplateView> {
    await this.ensureProject(projectId);
    return this.template(projectId);
  }

  async template(projectId: string): Promise<TemplateView> {
    const [t]: { subject: string; body: string; cc: string[]; columns: string[] }[] =
      await this.ds.query(
        `SELECT subject, body, cc, columns FROM project_email_templates
          WHERE project_id = $1 AND deleted_at IS NULL`,
        [projectId],
      );
    if (!t)
      return {
        projectId,
        custom: false,
        defaults: DEFAULTS,
        ...DEFAULT_TEMPLATE,
        cc: [],
        columns: [...DEFAULT_TEMPLATE.columns],
      };
    return {
      projectId,
      custom: true,
      defaults: DEFAULTS,
      subject: t.subject,
      body: t.body,
      cc: t.cc,
      // A column dropped from the code later is ignored rather than breaking the e-mail.
      columns: t.columns.filter((c): c is EmailColumn =>
        EMAIL_COLUMN_KEYS.includes(c as EmailColumn),
      ),
    };
  }

  async save(projectId: string, dto: EmailTemplateDto, actorId: string): Promise<TemplateView> {
    await this.ensureProject(projectId);
    await this.ds.query(
      `INSERT INTO project_email_templates (project_id, subject, body, cc, columns, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $6)
       ON CONFLICT (project_id) DO UPDATE
          SET subject = EXCLUDED.subject, body = EXCLUDED.body, cc = EXCLUDED.cc,
              columns = EXCLUDED.columns, updated_by = EXCLUDED.updated_by, updated_at = now(),
              deleted_at = NULL`,
      [projectId, dto.subject, dto.body, dto.cc, dto.columns, actorId],
    );
    await this.audit.record('email_template.update', 'project', projectId, {
      cc: dto.cc.length,
      columns: dto.columns,
    });
    return this.template(projectId);
  }

  private async ensureProject(projectId: string) {
    const [p] = await this.ds.query(`SELECT 1 FROM projects WHERE id = $1 AND deleted_at IS NULL`, [
      projectId,
    ]);
    if (!p) throw new ResourceNotFoundException('Projeto');
  }
}
