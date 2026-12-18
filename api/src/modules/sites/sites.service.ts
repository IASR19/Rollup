import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { paginate } from '../../common/dto/pagination.dto';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
} from '../../common/exceptions';
import { AppClsStore } from '../../common/types/cls-user';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { queryRows } from '../../shared/helpers/sql';
import { isUniqueViolation, withTransaction } from '../../shared/helpers/transaction';
import { dueDateSql, overdueSql, STARTED_STATES_SQL } from '../activities/activity.sql';
import { ActivityPlanningService } from '../activities/activity-planning.service';
import { AuditService } from '../audit/audit.service';
import { FileKind } from '../files/entities/stored-file.entity';
import { FilesService } from '../files/files.service';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import { ActivityState, FLOW_EDITABLE_STATES, STATE_LABEL } from '../pipeline/pipeline.rules';
import type { ExecutiveProject } from '../pmo/pmo.rules';
import { PipelineSyncService } from '../projects/pipeline-sync.service';
import { ProjectsService } from '../projects/projects.service';
import {
  BulkSitesDto,
  CreateSiteDto,
  ImportSitesDto,
  SiteListQuery,
  UpdateSiteDto,
} from './dto/site.dto';
import { Site } from './entities/site.entity';
import { SiteImportService } from './site-import.service';

const SORT_SQL: Record<string, string> = {
  clientCode: 's.client_code',
  siteCode: 's.site_code',
  uf: 's.uf',
  target: 't.month',
  demandReceivedAt: 's.demand_received_at',
  stage: 's.stage',
};

export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function stageLabel(stage: string, deliverables: Map<string, string>): string {
  switch (stage) {
    case 'DEMAND':
      return 'Demanda recebida';
    case 'PACKAGE_READY':
      return 'Pacote de entrada pronto';
    case 'SENT_TO_CLIENT':
      return 'Enviado ao cliente';
    case 'CLIENT_APPROVED':
      return 'Aprovado pelo cliente';
    default:
      if (stage.startsWith('DELIV:')) return `Em ${deliverables.get(stage.slice(6)) ?? 'produção'}`;
      return stage;
  }
}

interface SiteRow {
  id: string;
  client_code: string;
  site_code: string;
  name: string | null;
  uf: string;
  city: string | null;
  region: string | null;
  structure_type: string | null;
  tower_owner: string | null;
  latitude: string | null;
  longitude: string | null;
  scope_id: string | null;
  scope_name: string | null;
  scope_detail: string | null;
  target_id: string | null;
  target_month: string | null;
  demand_received_at: string;
  input_package_ready_at: Date | null;
  stage: string;
  notes: string | null;
  updated_at: Date;
}

const SITE_COLUMNS = `s.id, s.client_code, s.site_code, s.name, s.uf, s.city, s.region, s.structure_type,
  s.tower_owner, s.latitude, s.longitude, s.scope_id, sc.name AS scope_name, s.scope_detail, s.target_id,
  t.month AS target_month, to_char(s.demand_received_at, 'YYYY-MM-DD') AS demand_received_at,
  s.input_package_ready_at, s.stage, s.notes, s.updated_at`;

@Injectable()
export class SitesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly projects: ProjectsService,
    private readonly sync: PipelineSyncService,
    private readonly planning: ActivityPlanningService,
    private readonly importer: SiteImportService,
    private readonly audit: AuditService,
    private readonly cls: ClsService<AppClsStore>,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  private actorId(): string | null {
    return this.cls.isActive() ? (this.cls.get('user')?.id ?? null) : null;
  }

  private siteView(r: SiteRow, deliverables: Map<string, string>) {
    return {
      id: r.id,
      clientCode: r.client_code,
      siteCode: r.site_code,
      name: r.name,
      uf: r.uf,
      city: r.city,
      region: r.region,
      structureType: r.structure_type,
      towerOwner: r.tower_owner,
      latitude: r.latitude === null ? null : Number(r.latitude),
      longitude: r.longitude === null ? null : Number(r.longitude),
      scope: r.scope_id ? { id: r.scope_id, name: r.scope_name } : null,
      scopeDetail: r.scope_detail,
      target: r.target_id ? { id: r.target_id, month: r.target_month } : null,
      demandReceivedAt: r.demand_received_at,
      inputPackageReadyAt: r.input_package_ready_at,
      stage: r.stage,
      stageLabel: stageLabel(r.stage, deliverables),
      notes: r.notes,
      updatedAt: r.updated_at,
    };
  }

  private async deliverableNames(projectId: string) {
    // The prices stay out: the site pages never show money (and the PMO reads them).
    const pipeline = (await this.projects.pipeline(projectId)).map(
      ({ priceCents: _price, ...step }) => step,
    );
    return { pipeline, names: new Map(pipeline.map((p) => [p.id, p.name])) };
  }

  /** WHERE clause shared by the list and by "select all filtered" bulk actions. */
  buildFilter(q: SiteListQuery) {
    const where: string[] = ['s.project_id = $1', 's.deleted_at IS NULL'];
    const params: unknown[] = [q.projectId];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    if (q.search?.trim()) {
      const like = p(`%${escapeLike(q.search.trim())}%`);
      where.push(
        `(s.client_code ILIKE ${like} OR s.site_code ILIKE ${like} OR s.name ILIKE ${like} OR s.city ILIKE ${like})`,
      );
    }
    if (q.targetId === 'none') where.push('s.target_id IS NULL');
    else if (q.targetId) where.push(`s.target_id = ${p(q.targetId)}`);
    if (q.scopeId) where.push(`s.scope_id = ${p(q.scopeId)}`);
    if (q.uf) where.push(`s.uf = ${p(q.uf)}`);
    if (q.region) where.push(`s.region = ${p(q.region)}`);
    if (q.stage) where.push(`s.stage = ${p(q.stage)}`);
    if (q.packageReady !== undefined)
      where.push(
        q.packageReady
          ? 's.input_package_ready_at IS NOT NULL'
          : 's.input_package_ready_at IS NULL',
      );
    // How the executive project of the site's PMTS was checked, while it waits for our Pré-Solução.
    if (q.executiveProject)
      where.push(
        `EXISTS (SELECT 1 FROM pmo_sites ps WHERE ps.pmts = s.client_code AND ps.deleted_at IS NULL
                   AND ps.in_sheet AND ps.next_step = 'SOLUTION'
                   AND ps.executive_project = ${p(q.executiveProject)})`,
      );

    const act: string[] = [];
    if (q.projectDeliverableId) act.push(`a.project_deliverable_id = ${p(q.projectDeliverableId)}`);
    if (q.partnerId === 'none') act.push('a.partner_id IS NULL');
    else if (q.partnerId) act.push(`a.partner_id = ${p(q.partnerId)}`);
    if (q.state) act.push(`a.state = ${p(q.state)}`);
    if (q.overdue) act.push(overdueSql(p(todaySaoPaulo())));
    if (act.length && (q.partnerId || q.state || q.overdue))
      where.push(
        `EXISTS (SELECT 1 FROM activities a WHERE a.site_id = s.id AND a.deleted_at IS NULL AND ${act.join(' AND ')})`,
      );
    return { sql: where.join(' AND '), params };
  }

  async list(q: SiteListQuery) {
    await this.projects.ensureExists(q.projectId);
    const { page, pageSize, skip, take } = paginate(q);
    const { sql, params } = this.buildFilter(q);
    const order = `${SORT_SQL[q.sort ?? 'clientCode']} ${q.dir === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, s.client_code ASC`;
    const from = `FROM sites s LEFT JOIN targets t ON t.id = s.target_id LEFT JOIN scopes sc ON sc.id = s.scope_id`;
    const [rows, count, { pipeline, names }] = await Promise.all([
      this.ds.query<SiteRow[]>(
        `SELECT ${SITE_COLUMNS} ${from} WHERE ${sql} ORDER BY ${order} LIMIT ${take} OFFSET ${skip}`,
        params,
      ),
      this.ds.query<{ n: number }[]>(`SELECT COUNT(*)::int AS n ${from} WHERE ${sql}`, params),
      this.deliverableNames(q.projectId),
    ]);
    const [activities, pmo] = await Promise.all([
      this.activitiesOf(rows.map((r) => r.id)),
      this.pmoOf(rows.map((r) => r.client_code)),
    ]);
    return {
      items: rows.map((r) => ({
        ...this.siteView(r, names),
        activities: activities.get(r.id) ?? [],
        pmo: pmo.get(r.client_code) ?? null,
      })),
      total: count[0]?.n ?? 0,
      page,
      pageSize,
      pipeline,
    };
  }

  /**
   * The PMTS of the latest PMO sheet behind each site (same client code): what is left for us and
   * how we checked its executive project, so the list shows it without opening the Painel PMO.
   */
  private async pmoOf(codes: string[]) {
    const out = new Map<
      string,
      {
        id: string;
        nextStep: string | null;
        executiveProject: { status: ExecutiveProject; at: Date | null; by: string | null };
      }
    >();
    if (!codes.length) return out;
    const rows = await this.ds.query<
      {
        id: string;
        pmts: string;
        next_step: string | null;
        executive_project: ExecutiveProject;
        executive_project_at: Date | null;
        by_name: string | null;
      }[]
    >(
      `SELECT ps.id, ps.pmts, ps.next_step, ps.executive_project, ps.executive_project_at,
              u.name AS by_name
         FROM pmo_sites ps LEFT JOIN users u ON u.id = ps.executive_project_by
        WHERE ps.deleted_at IS NULL AND ps.in_sheet AND ps.pmts = ANY($1)`,
      [codes],
    );
    for (const r of rows)
      out.set(r.pmts, {
        id: r.id,
        nextStep: r.next_step,
        executiveProject: {
          status: r.executive_project,
          at: r.executive_project_at,
          by: r.by_name,
        },
      });
    return out;
  }

  /** Every id matching the filters (bulk "select all" across pages). */
  async listIds(q: SiteListQuery): Promise<string[]> {
    const { sql, params } = this.buildFilter(q);
    const rows: { id: string }[] = await this.ds.query(
      `SELECT s.id FROM sites s WHERE ${sql} ORDER BY s.client_code LIMIT 5000`,
      params,
    );
    return rows.map((r) => r.id);
  }

  private async activitiesOf(siteIds: string[]) {
    const map = new Map<string, ReturnType<typeof activityView>[]>();
    if (!siteIds.length) return map;
    const rows: ActivityRow[] = await this.ds.query(
      `SELECT a.id, a.site_id, a.project_deliverable_id, dt.code, dt.name AS deliverable_name, a.state, a.revision,
              a.partner_id, p.name AS partner_name,
              to_char(a.planned_date, 'YYYY-MM-DD') AS planned_date,
              to_char(a.replanned_date, 'YYYY-MM-DD') AS replanned_date,
              to_char(a.forecast_date, 'YYYY-MM-DD') AS forecast_date,
              to_char(a.actual_date, 'YYYY-MM-DD') AS actual_date,
              to_char(a.sla_due_date, 'YYYY-MM-DD') AS sla_due_date,
              to_char(${dueDateSql()}, 'YYYY-MM-DD') AS due_date, a.rework_source,
              a.delivery_released_at, a.delivery_release_source, a.first_delivered_at
         FROM activities a
         JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
         LEFT JOIN partners p ON p.id = a.partner_id
        WHERE a.site_id = ANY($1) AND a.deleted_at IS NULL
        ORDER BY pd.position`,
      [siteIds],
    );
    for (const r of rows) {
      const list = map.get(r.site_id) ?? [];
      list.push(activityView(r));
      map.set(r.site_id, list);
    }
    return map;
  }

  async get(id: string) {
    const rows: (SiteRow & { project_id: string })[] = await this.ds.query(
      `SELECT ${SITE_COLUMNS}, s.project_id FROM sites s
         LEFT JOIN targets t ON t.id = s.target_id LEFT JOIN scopes sc ON sc.id = s.scope_id
        WHERE s.id = $1 AND s.deleted_at IS NULL`,
      [id],
    );
    const row = rows[0];
    if (!row) throw new ResourceNotFoundException('Site');
    const project = await this.projects.ensureExists(row.project_id);
    const { pipeline, names } = await this.deliverableNames(row.project_id);
    const activities = (await this.activitiesOf([id])).get(id) ?? [];
    const events: EventRow[] = await this.ds.query(
      `SELECT e.id, e.activity_id, e.kind, e.from_state, e.to_state, e.revision, e.action, e.reason, e.data,
              e.created_at, u.name AS user_name, rc.name AS category
         FROM activity_events e
         LEFT JOIN users u ON u.id = e.created_by
         LEFT JOIN rejection_categories rc ON rc.id = e.rejection_category_id
        -- Created columns of the board have their own audience: told on the task page only.
        WHERE e.site_id = $1 AND e.kind <> 'COLUMN'
        ORDER BY e.created_at DESC
        LIMIT 200`,
      [id],
    );
    return {
      ...this.siteView(row, names),
      project: { id: project.id, name: project.name, dependencyTrigger: project.dependencyTrigger },
      pipeline,
      activities,
      inputPackage: await this.files.list({ siteId: id, kind: FileKind.INPUT_PACKAGE }),
      attachmentFields: await this.ds.query<{ id: string; name: string }[]>(
        `SELECT id, name FROM attachment_fields WHERE project_id = $1 AND active = true AND deleted_at IS NULL ORDER BY position, name`,
        [project.id],
      ),
      history: events.map((e) => ({
        id: e.id,
        activityId: e.activity_id,
        kind: e.kind,
        fromState: e.from_state,
        toState: e.to_state,
        revision: e.revision,
        action: e.action,
        reason: e.reason,
        category: e.category,
        data: e.data,
        createdAt: e.created_at,
        userName: e.user_name,
      })),
    };
  }

  private async checkRefs(
    manager: EntityManager,
    projectId: string,
    dto: { scopeId?: string | null; targetId?: string | null },
  ) {
    if (dto.scopeId) {
      const ok: unknown[] = await manager.query(
        `SELECT 1 FROM scopes WHERE id = $1 AND deleted_at IS NULL`,
        [dto.scopeId],
      );
      if (!ok.length)
        throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Escopo não encontrado.');
    }
    if (dto.targetId) {
      const ok: unknown[] = await manager.query(
        `SELECT 1 FROM targets WHERE id = $1 AND project_id = $2`,
        [dto.targetId, projectId],
      );
      if (!ok.length)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'A meta não pertence a este projeto.',
        );
    }
  }

  async create(dto: CreateSiteDto) {
    const id = await withTransaction(this.ds, async (manager) => {
      await this.projects.ensureExists(dto.projectId, manager);
      await this.checkRefs(manager, dto.projectId, dto);
      const repo = manager.getRepository(Site);
      const site = await repo
        .save(
          repo.create({
            projectId: dto.projectId,
            clientCode: dto.clientCode,
            siteCode: dto.siteCode,
            name: dto.name ?? null,
            uf: dto.uf,
            city: dto.city ?? null,
            region: dto.region ?? null,
            structureType: dto.structureType ?? null,
            towerOwner: dto.towerOwner ?? null,
            latitude: dto.latitude ?? null,
            longitude: dto.longitude ?? null,
            scopeId: dto.scopeId ?? null,
            scopeDetail: dto.scopeDetail ?? null,
            targetId: dto.targetId ?? null,
            notes: dto.notes ?? null,
            ...(dto.demandReceivedAt ? { demandReceivedAt: dto.demandReceivedAt } : {}),
          }),
        )
        .catch((e) => {
          throw this.mapUnique(e);
        });
      await this.sync.syncSites(manager, [site.id], this.actorId());
      await this.audit.record(
        'site.create',
        'site',
        site.id,
        { clientCode: site.clientCode },
        manager,
      );
      return site.id;
    });
    return this.get(id);
  }

  async update(id: string, dto: UpdateSiteDto) {
    await withTransaction(this.ds, async (manager) => {
      const site = await manager.getRepository(Site).findOneBy({ id });
      if (!site) throw new ResourceNotFoundException('Site');
      await this.checkRefs(manager, site.projectId, dto);
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(dto)) if (v !== undefined) patch[k] = v;
      if (!Object.keys(patch).length) return;
      await manager
        .getRepository(Site)
        .update(id, patch)
        .catch((e) => {
          throw this.mapUnique(e);
        });
      await this.audit.record('site.update', 'site', id, { fields: Object.keys(patch) }, manager);
    });
    return this.get(id);
  }

  async remove(id: string) {
    const site = await this.ds.getRepository(Site).findOneBy({ id });
    if (!site) throw new ResourceNotFoundException('Site');
    const res = await this.bulk({ projectId: site.projectId, siteIds: [id], action: 'DELETE' });
    if (!res.updated)
      throw new BusinessException(
        CommonErrorCodes.CONFLICT,
        'Este site já tem atividades em andamento e não pode ser excluído.',
      );
  }

  async bulk(dto: BulkSitesDto) {
    const actor = this.actorId();
    const siteIds = [...new Set(dto.siteIds)];
    const outbox: Outbox = [];
    const res = await withTransaction(this.ds, async (manager) => {
      await this.projects.ensureExists(dto.projectId, manager);
      const owned: { n: number }[] = await manager.query(
        `SELECT COUNT(*)::int AS n FROM sites WHERE id = ANY($1) AND project_id = $2 AND deleted_at IS NULL`,
        [siteIds, dto.projectId],
      );
      if ((owned[0]?.n ?? 0) !== siteIds.length)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'Alguns sites selecionados não existem mais ou são de outro projeto. Atualize a lista.',
        );
      if (dto.projectDeliverableId) {
        const ok: unknown[] = await manager.query(
          `SELECT 1 FROM project_deliverables WHERE id = $1 AND project_id = $2`,
          [dto.projectDeliverableId, dto.projectId],
        );
        if (!ok.length)
          throw new BusinessException(
            CommonErrorCodes.VALIDATION_FAILED,
            'Documento fora do pipeline.',
          );
      }

      let result: { updated: number; skipped?: number };
      switch (dto.action) {
        case 'SET_TARGET': {
          if (dto.targetId === undefined)
            throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Escolha a meta.');
          await this.checkRefs(manager, dto.projectId, { targetId: dto.targetId });
          const rows = await queryRows(
            manager,
            `UPDATE sites SET target_id = $2, updated_at = now(), updated_by = $3
              WHERE id = ANY($1) AND target_id IS DISTINCT FROM $2::uuid RETURNING id`,
            [siteIds, dto.targetId, actor],
          );
          result = { updated: rows.length };
          break;
        }
        case 'SET_FLOW': {
          if (!dto.projectDeliverableId || !dto.flowStatus)
            throw new BusinessException(
              CommonErrorCodes.VALIDATION_FAILED,
              'Escolha a etapa e a situação dela no fluxo.',
            );
          const ids = await this.planning.activityIds(manager, {
            siteIds,
            projectDeliverableId: dto.projectDeliverableId,
          });
          result = await this.planning.applyFlow(manager, ids, dto.flowStatus, actor);
          break;
        }
        case 'RELEASE_DELIVERY': {
          if (!dto.projectDeliverableId)
            throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Escolha a etapa.');
          const ids = await this.planning.activityIds(manager, {
            siteIds,
            projectDeliverableId: dto.projectDeliverableId,
          });
          result = await this.planning.release(manager, ids, actor!);
          break;
        }
        case 'ASSIGN_PARTNER': {
          if (dto.partnerId === undefined)
            throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Escolha o executor.');
          result = await this.planning.assignPartner(
            manager,
            { siteIds, projectDeliverableId: dto.projectDeliverableId },
            dto.partnerId,
            actor,
            outbox,
          );
          break;
        }
        case 'SET_DATES': {
          result = await this.planning.setDates(
            manager,
            { siteIds, projectDeliverableId: dto.projectDeliverableId },
            { plannedDate: dto.plannedDate, replannedDate: dto.replannedDate },
            actor,
          );
          break;
        }
        case 'PACKAGE_READY': {
          const rows = await queryRows(
            manager,
            `UPDATE sites SET input_package_ready_at = now(), updated_at = now(), updated_by = $2
              WHERE id = ANY($1) AND input_package_ready_at IS NULL RETURNING id`,
            [siteIds, actor],
          );
          await this.sync.syncSites(manager, siteIds, actor);
          result = { updated: rows.length };
          break;
        }
        case 'PACKAGE_NOT_READY': {
          const rows = await queryRows(
            manager,
            `UPDATE sites SET input_package_ready_at = NULL, updated_at = now(), updated_by = $2
              WHERE id = ANY($1) AND input_package_ready_at IS NOT NULL RETURNING id`,
            [siteIds, actor],
          );
          // SLA clock restarts when the package is ready again (work not yet started only).
          await manager.query(
            `UPDATE activities
                SET available_at = NULL, sla_due_date = NULL,
                    -- a planned date that only mirrored the SLA is recomputed with the new clock
                    planned_date = CASE WHEN planned_date = sla_due_date THEN NULL ELSE planned_date END
              WHERE site_id = ANY($1) AND deleted_at IS NULL
                AND (state = 'TODO' OR (state = 'PENDING' AND started_at IS NULL))`,
            [siteIds],
          );
          await this.sync.refreshStages(manager, siteIds);
          result = { updated: rows.length };
          break;
        }
        case 'DELETE': {
          // Only sites whose work never started can be removed (logical delete).
          const removable: { id: string }[] = await manager.query(
            `SELECT s.id FROM sites s
              WHERE s.id = ANY($1)
                AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.site_id = s.id AND a.deleted_at IS NULL
                                  AND a.state IN ${STARTED_STATES_SQL})`,
            [siteIds],
          );
          const ids = removable.map((r) => r.id);
          if (ids.length) {
            await manager.query(
              `UPDATE activities SET deleted_at = now(), updated_by = $2 WHERE site_id = ANY($1) AND deleted_at IS NULL`,
              [ids, actor],
            );
            await manager.query(
              `UPDATE sites SET deleted_at = now(), updated_by = $2 WHERE id = ANY($1)`,
              [ids, actor],
            );
          }
          result = { updated: ids.length, skipped: siteIds.length - ids.length };
          break;
        }
      }
      await this.audit.record(
        `sites.bulk.${dto.action.toLowerCase()}`,
        'project',
        dto.projectId,
        { sites: siteIds.length, ...result },
        manager,
      );
      return result;
    });
    await this.notifications.flush(outbox);
    return res;
  }

  validateImport(dto: ImportSitesDto) {
    return this.importer.validate(dto);
  }

  commitImport(dto: ImportSitesDto) {
    return this.importer.commit(dto, this.actorId());
  }

  private mapUnique(error: unknown) {
    if (isUniqueViolation(error))
      return new ConflictException(
        CommonErrorCodes.SITE_CLIENT_CODE_TAKEN,
        'Já existe um site com este código do cliente neste projeto.',
      );
    return error;
  }
}

interface ActivityRow {
  id: string;
  site_id: string;
  project_deliverable_id: string;
  code: string;
  deliverable_name: string;
  state: ActivityState;
  revision: number;
  partner_id: string | null;
  partner_name: string | null;
  planned_date: string | null;
  replanned_date: string | null;
  forecast_date: string | null;
  actual_date: string | null;
  sla_due_date: string | null;
  due_date: string | null;
  rework_source: string | null;
  delivery_released_at: Date | null;
  delivery_release_source: string | null;
  first_delivered_at: Date | null;
}

interface EventRow {
  id: string;
  activity_id: string;
  kind: string;
  from_state: string | null;
  to_state: string | null;
  revision: number;
  action: string | null;
  reason: string | null;
  data: Record<string, unknown> | null;
  created_at: Date;
  user_name: string | null;
  category: string | null;
}

function activityView(r: ActivityRow) {
  return {
    id: r.id,
    projectDeliverableId: r.project_deliverable_id,
    deliverableCode: r.code,
    deliverableName: r.deliverable_name,
    state: r.state,
    stateLabel: STATE_LABEL[r.state],
    revision: r.revision,
    reworkSource: r.rework_source,
    partner: r.partner_id ? { id: r.partner_id, name: r.partner_name } : null,
    plannedDate: r.planned_date,
    replannedDate: r.replanned_date,
    forecastDate: r.forecast_date,
    actualDate: r.actual_date,
    slaDueDate: r.sla_due_date,
    dueDate: r.due_date,
    deliveryReleased: r.delivery_released_at !== null,
    deliveryReleaseSource: r.delivery_release_source,
    /** The flow of this step can still be edited (nothing delivered yet). */
    flowEditable: r.first_delivered_at === null && FLOW_EDITABLE_STATES.includes(r.state),
  };
}
