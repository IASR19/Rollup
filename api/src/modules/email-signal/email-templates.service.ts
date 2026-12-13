import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { ResourceNotFoundException, ValidationException } from '../../common/exceptions';
import { AuditService } from '../audit/audit.service';
import { DEFAULT_REPORT_TEMPLATE, REPORT_COLUMN_KEYS, ReportColumn } from './client-report.rules';
import { EmailTemplateDto } from './dto/email-signal.dto';
import {
  DEFAULT_TEMPLATE,
  EMAIL_COLUMN_KEYS,
  EmailColumn,
  EmailTemplateKind,
} from './email-signal.rules';

export interface TemplateView<C extends string = string> {
  projectId: string;
  kind: EmailTemplateKind;
  /** False while the project still uses the default template of this kind. */
  custom: boolean;
  subject: string;
  body: string;
  /** Recipients (the report to the client; always empty in the demand, sent to the executor). */
  to: string[];
  cc: string[];
  columns: C[];
  /** The default template, for "Restaurar padrão" on the screen. */
  defaults: { subject: string; body: string; columns: C[] };
}

/** Per kind: the default template and the columns its table accepts. */
const KINDS: Record<
  EmailTemplateKind,
  { subject: string; body: string; columns: readonly string[]; keys: readonly string[] }
> = {
  DEMAND: { ...DEFAULT_TEMPLATE, keys: EMAIL_COLUMN_KEYS },
  CLIENT_REPORT: { ...DEFAULT_REPORT_TEMPLATE, keys: REPORT_COLUMN_KEYS },
};

/** Per-project e-mail templates (Controle de e-mail, superadmin only; decisions I109, I115). */
@Injectable()
export class EmailTemplatesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const rows: {
      id: string;
      name: string;
      active: boolean;
      customKinds: EmailTemplateKind[];
    }[] = await this.ds.query(
      `SELECT p.id, p.name, p.active,
              COALESCE(array_agg(t.kind ORDER BY t.kind) FILTER (WHERE t.id IS NOT NULL), '{}')
                AS "customKinds"
         FROM projects p
         LEFT JOIN project_email_templates t ON t.project_id = p.id AND t.deleted_at IS NULL
        WHERE p.deleted_at IS NULL
        GROUP BY p.id
        ORDER BY p.active DESC, p.name`,
    );
    return { items: rows.map((r) => ({ ...r, custom: r.customKinds.length > 0 })) };
  }

  /** The saved template of that kind, or the default one. */
  async get(projectId: string, kind: EmailTemplateKind): Promise<TemplateView> {
    await this.ensureProject(projectId);
    return this.load(projectId, kind);
  }

  /** The executor's demand ("Sinalizar via e-mail"). */
  template(projectId: string): Promise<TemplateView<EmailColumn>> {
    return this.load(projectId, 'DEMAND') as Promise<TemplateView<EmailColumn>>;
  }

  /** The daily report to the client. */
  reportTemplate(projectId: string): Promise<TemplateView<ReportColumn>> {
    return this.load(projectId, 'CLIENT_REPORT') as Promise<TemplateView<ReportColumn>>;
  }

  async save(
    projectId: string,
    kind: EmailTemplateKind,
    dto: EmailTemplateDto,
    actorId: string,
  ): Promise<TemplateView> {
    await this.ensureProject(projectId);
    const keys = KINDS[kind].keys;
    if (dto.columns.some((c) => !keys.includes(c)))
      throw new ValidationException({ columns: ['Coluna desconhecida.'] });
    // The demand's recipient is the executor: a list typed for it would never be used.
    const to = kind === 'CLIENT_REPORT' ? (dto.to ?? []) : [];
    await this.ds.query(
      `INSERT INTO project_email_templates
              (project_id, kind, subject, body, "to", cc, columns, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
       ON CONFLICT (project_id, kind) DO UPDATE
          SET subject = EXCLUDED.subject, body = EXCLUDED.body, "to" = EXCLUDED."to",
              cc = EXCLUDED.cc, columns = EXCLUDED.columns, updated_by = EXCLUDED.updated_by,
              updated_at = now(), deleted_at = NULL`,
      [projectId, kind, dto.subject, dto.body, to, dto.cc, dto.columns, actorId],
    );
    await this.audit.record('email_template.update', 'project', projectId, {
      kind,
      to: to.length,
      cc: dto.cc.length,
      columns: dto.columns,
    });
    return this.load(projectId, kind);
  }

  private async load(projectId: string, kind: EmailTemplateKind): Promise<TemplateView> {
    const d = KINDS[kind];
    const defaults = { subject: d.subject, body: d.body, columns: [...d.columns] };
    const [t]: { subject: string; body: string; to: string[]; cc: string[]; columns: string[] }[] =
      await this.ds.query(
        `SELECT subject, body, "to", cc, columns FROM project_email_templates
          WHERE project_id = $1 AND kind = $2 AND deleted_at IS NULL`,
        [projectId, kind],
      );
    if (!t) return { projectId, kind, custom: false, defaults, ...defaults, to: [], cc: [] };
    return {
      projectId,
      kind,
      custom: true,
      defaults,
      subject: t.subject,
      body: t.body,
      to: t.to,
      cc: t.cc,
      // A column dropped from the code later is ignored rather than breaking the e-mail.
      columns: t.columns.filter((c) => d.keys.includes(c)),
    };
  }

  private async ensureProject(projectId: string) {
    const [p] = await this.ds.query(`SELECT 1 FROM projects WHERE id = $1 AND deleted_at IS NULL`, [
      projectId,
    ]);
    if (!p) throw new ResourceNotFoundException('Projeto');
  }
}
