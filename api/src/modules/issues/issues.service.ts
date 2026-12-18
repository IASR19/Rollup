import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException, ResourceNotFoundException } from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import { confidentialText } from '../pmo/pmo.rules';
import { CreateIssueDto, IssueListQuery, ResolveIssueDto, UpdateIssueDto } from './dto/issue.dto';
import { Issue, IssueOwner, IssueStatus } from './entities/issue.entity';

export const OWNER_LABEL: Record<IssueOwner, string> = {
  PARTNER: 'Executor',
  ROLLUP: 'Equipe Rollup',
  CLIENT: 'Cliente',
};

interface IssueRow {
  id: string;
  project_id: string;
  project_name: string;
  nickname: string;
  confidential: boolean;
  client_name: string;
  /** Set when the issue stopped the task (board column Pendência). */
  paused_state: string | null;
  site_id: string;
  site_code: string;
  client_code: string;
  activity_id: string | null;
  deliverable_name: string | null;
  partner_id: string | null;
  title: string;
  description: string | null;
  owner: IssueOwner;
  status: IssueStatus;
  due_date: string | null;
  resolution: string | null;
  resolved_at: Date | null;
  created_at: Date;
  creator: string | null;
  creator_role: string | null;
  resolver: string | null;
  resolver_role: string | null;
}

/** Pendências of sites/activities. Partners see and open issues only on their own activities. */
@Injectable()
export class IssuesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private async rows(where: string[], params: unknown[], manager: EntityManager = this.ds.manager) {
    return manager.query<IssueRow[]>(
      `SELECT i.id, i.project_id, pr.name AS project_name, pr.nickname, pr.confidential, pr.client_name, i.paused_state, i.site_id, s.site_code, s.client_code,
              i.activity_id, dt.name AS deliverable_name, a.partner_id, i.title, i.description, i.owner, i.status,
              to_char(i.due_date, 'YYYY-MM-DD') AS due_date, i.resolution, i.resolved_at, i.created_at,
              cu.name AS creator, cu.role AS creator_role, ru.name AS resolver, ru.role AS resolver_role
         FROM issues i
         JOIN projects pr ON pr.id = i.project_id
         JOIN sites s ON s.id = i.site_id
         LEFT JOIN activities a ON a.id = i.activity_id
         LEFT JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
         LEFT JOIN users cu ON cu.id = i.created_by
         LEFT JOIN users ru ON ru.id = i.resolved_by
        WHERE i.deleted_at IS NULL AND ${where.join(' AND ')}
        ORDER BY (i.status = 'OPEN') DESC, i.due_date ASC NULLS LAST, i.created_at DESC
        LIMIT 500`,
      params,
    );
  }

  private view(r: IssueRow, user: ClsUser) {
    const partnerView = user.role === UserRole.PARTNER;
    const text = (t: string | null) =>
      partnerView && r.confidential ? confidentialText(t, r.client_name) : t;
    const mask = (name: string | null, role: string | null) =>
      partnerView && role !== 'PARTNER' && name ? 'Equipe Rollup' : name;
    return {
      id: r.id,
      project: {
        id: r.project_id,
        name: partnerView && r.confidential ? r.nickname : r.project_name,
      },
      site: { id: r.site_id, siteCode: r.site_code, clientCode: r.client_code },
      activity: r.activity_id ? { id: r.activity_id, deliverableName: r.deliverable_name } : null,
      title: text(r.title),
      description: text(r.description),
      owner: r.owner,
      ownerLabel: OWNER_LABEL[r.owner],
      status: r.status,
      dueDate: r.due_date,
      resolution: text(r.resolution),
      resolvedAt: r.resolved_at,
      createdAt: r.created_at,
      createdBy: mask(r.creator, r.creator_role),
      resolvedBy: mask(r.resolver, r.resolver_role),
      canResolve:
        r.status === IssueStatus.OPEN &&
        !r.paused_state &&
        (!partnerView || r.owner === IssueOwner.PARTNER),
    };
  }

  /** Scope: partners only reach issues attached to activities of their company. */
  private scope(user: ClsUser, params: unknown[]) {
    if (user.role === UserRole.PARTNER) return [`a.partner_id = $${params.push(user.partnerId)}`];
    return ['true'];
  }

  async list(q: IssueListQuery, user: ClsUser) {
    const params: unknown[] = [];
    const where = this.scope(user, params);
    if (q.projectId) where.push(`i.project_id = $${params.push(q.projectId)}`);
    if (q.siteId) where.push(`i.site_id = $${params.push(q.siteId)}`);
    if (q.activityId) where.push(`i.activity_id = $${params.push(q.activityId)}`);
    if (q.status) where.push(`i.status = $${params.push(q.status)}`);
    if (q.owner) where.push(`i.owner = $${params.push(q.owner)}`);
    return { items: (await this.rows(where, params)).map((r) => this.view(r, user)) };
  }

  private async one(id: string, user: ClsUser, manager?: EntityManager) {
    const params: unknown[] = [id];
    const rows = await this.rows([`i.id = $1`, ...this.scope(user, params)], params, manager);
    if (!rows[0]) throw new ResourceNotFoundException('Pendência');
    return rows[0];
  }

  private link(r: { activity_id: string | null; site_id: string }, forPartner: boolean) {
    if (forPartner) return r.activity_id ? `/parceiro/atividades/${r.activity_id}` : '/parceiro';
    return r.activity_id ? `/admin/atividades/${r.activity_id}` : `/admin/sites/${r.site_id}`;
  }

  /** Tells the other side: partner-created → admins; admin-created on an activity → the partner. */
  private async announce(
    manager: EntityManager,
    r: IssueRow,
    user: ClsUser,
    title: string,
    outbox: Outbox,
  ) {
    const body = `${r.site_code}${r.deliverable_name ? ` · ${r.deliverable_name}` : ''}: ${r.title}`;
    if (user.role === UserRole.PARTNER)
      await this.notifications.notifyAdmins(manager, {
        kind: 'ISSUE',
        title,
        body,
        link: this.link(r, false),
      });
    else if (r.partner_id)
      await this.notifications.notifyPartner(
        manager,
        r.partner_id,
        { kind: 'ISSUE', title, body, link: this.link(r, true) },
        outbox,
      );
  }

  async create(dto: CreateIssueDto, user: ClsUser) {
    const outbox: Outbox = [];
    const issue = await withTransaction(this.ds, async (manager) => {
      let siteId = dto.siteId ?? null;
      let projectId: string;
      if (dto.activityId) {
        const rows: { site_id: string; project_id: string; partner_id: string | null }[] =
          await manager.query(
            `SELECT site_id, project_id, partner_id FROM activities WHERE id = $1 AND deleted_at IS NULL`,
            [dto.activityId],
          );
        const a = rows[0];
        if (!a || (user.role === UserRole.PARTNER && a.partner_id !== user.partnerId))
          throw new ResourceNotFoundException('Atividade');
        siteId = a.site_id;
        projectId = a.project_id;
      } else {
        if (user.role === UserRole.PARTNER)
          throw new BusinessException(
            CommonErrorCodes.ISSUE_NOT_ALLOWED,
            'Abra a pendência a partir de uma das suas atividades.',
          );
        const rows: { project_id: string }[] = await manager.query(
          `SELECT project_id FROM sites WHERE id = $1 AND deleted_at IS NULL`,
          [siteId],
        );
        if (!rows[0]) throw new ResourceNotFoundException('Site');
        projectId = rows[0].project_id;
      }
      const saved = await manager.getRepository(Issue).save(
        manager.getRepository(Issue).create({
          projectId,
          siteId: siteId!,
          activityId: dto.activityId ?? null,
          title: dto.title,
          description: dto.description ?? null,
          owner: dto.owner,
          dueDate: dto.dueDate ?? null,
          createdBy: user.id,
        }),
      );
      const row = await this.one(saved.id, user, manager);
      await this.announce(manager, row, user, 'Nova pendência', outbox);
      await this.audit.record(
        'issue.create',
        'issue',
        saved.id,
        { owner: dto.owner, siteId },
        manager,
      );
      return row;
    });
    await this.notifications.flush(outbox);
    return this.view(issue, user);
  }

  async update(id: string, dto: UpdateIssueDto, user: ClsUser) {
    await this.one(id, user);
    const patch: Partial<Issue> = { updatedBy: user.id };
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.owner !== undefined) patch.owner = dto.owner;
    if (dto.dueDate !== undefined) patch.dueDate = dto.dueDate;
    await this.ds.getRepository(Issue).update(id, patch);
    await this.audit.record('issue.update', 'issue', id, { fields: Object.keys(dto) });
    return this.view(await this.one(id, user), user);
  }

  /** One that stopped the task is solved on the task: that is what puts it back to work. */
  private assertNotPausing(r: IssueRow) {
    if (r.paused_state)
      throw new BusinessException(
        CommonErrorCodes.ISSUE_NOT_ALLOWED,
        'Esta pendência parou a tarefa: ela é tratada na página da tarefa ou no Quadro.',
      );
  }

  async resolve(id: string, dto: ResolveIssueDto, user: ClsUser) {
    const outbox: Outbox = [];
    const row = await withTransaction(this.ds, async (manager) => {
      const r = await this.one(id, user, manager);
      this.assertNotPausing(r);
      if (r.status !== IssueStatus.OPEN)
        throw new BusinessException(
          CommonErrorCodes.ISSUE_NOT_ALLOWED,
          'Esta pendência já foi resolvida.',
        );
      if (user.role === UserRole.PARTNER && r.owner !== IssueOwner.PARTNER)
        throw new BusinessException(
          CommonErrorCodes.ISSUE_NOT_ALLOWED,
          'Só a equipe Rollup resolve pendências que não são suas.',
        );
      await manager.getRepository(Issue).update(id, {
        status: IssueStatus.RESOLVED,
        resolvedAt: new Date(),
        resolvedBy: user.id,
        resolution: dto.resolution ?? null,
        updatedBy: user.id,
      });
      await this.announce(manager, r, user, 'Pendência resolvida', outbox);
      await this.audit.record('issue.resolve', 'issue', id, undefined, manager);
      return this.one(id, user, manager);
    });
    await this.notifications.flush(outbox);
    return this.view(row, user);
  }

  async reopen(id: string, user: ClsUser) {
    const r = await this.one(id, user);
    this.assertNotPausing(r);
    if (r.status === IssueStatus.OPEN) return this.view(r, user);
    await this.ds.getRepository(Issue).update(id, {
      status: IssueStatus.OPEN,
      resolvedAt: null,
      resolvedBy: null,
      resolution: null,
      updatedBy: user.id,
    });
    await this.audit.record('issue.reopen', 'issue', id);
    return this.view(await this.one(id, user), user);
  }
}
