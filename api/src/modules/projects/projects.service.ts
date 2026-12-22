import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
} from '../../common/exceptions';
import { isUniqueViolation, withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { DeliverableType } from '../catalog/entities/catalog.entities';
import {
  CreateProjectDto,
  NamedListDto,
  PipelineItemDto,
  TargetDto,
  UpdateProjectDto,
} from './dto/project.dto';
import {
  AttachmentField,
  ChecklistItem,
  DEFAULT_PIPELINE,
  DEFAULT_REJECTION_CATEGORIES,
  Project,
  ProjectDeliverable,
  RejectionCategory,
  Target,
} from './entities/project.entities';
import { PipelineSyncService } from './pipeline-sync.service';

/** Project as partners may see it: confidential projects show only the nickname. */
export function partnerProjectView(
  p: Pick<Project, 'id' | 'name' | 'nickname' | 'clientName' | 'confidential'>,
) {
  return {
    id: p.id,
    name: p.confidential ? p.nickname : p.name,
    clientName: p.confidential ? null : p.clientName,
  };
}

function projectView(p: Project) {
  return {
    id: p.id,
    name: p.name,
    nickname: p.nickname,
    clientName: p.clientName,
    vendorName: p.vendorName,
    startDate: p.startDate,
    endDate: p.endDate,
    confidential: p.confidential,
    active: p.active,
    dependencyTrigger: p.dependencyTrigger,
    notes: p.notes,
    createdAt: p.createdAt,
  };
}

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(Project) private readonly projects: Repository<Project>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly sync: PipelineSyncService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const projects = await this.projects.find({ order: { active: 'DESC', name: 'ASC' } });
    const counts: { project_id: string; total: string }[] = await this.ds.query(
      `SELECT project_id, COUNT(*) AS total FROM sites WHERE deleted_at IS NULL GROUP BY project_id`,
    );
    const byProject = new Map(counts.map((c) => [c.project_id, Number(c.total)]));
    return {
      items: projects.map((p) => ({ ...projectView(p), siteCount: byProject.get(p.id) ?? 0 })),
    };
  }

  async ensureExists(id: string, manager?: EntityManager) {
    const p = await (manager ?? this.ds.manager).getRepository(Project).findOneBy({ id });
    if (!p) throw new ResourceNotFoundException('Projeto');
    return p;
  }

  /** `prices`: the documents' prices go only to the admin (money is never shown to the PMO). */
  async get(id: string, { prices }: { prices: boolean } = { prices: true }) {
    const project = await this.ensureExists(id);
    const [pipeline, targets, categories, checklist, siteCount, fields] = await Promise.all([
      this.pipeline(id),
      this.ds.getRepository(Target).find({ where: { projectId: id }, order: { month: 'ASC' } }),
      this.ds
        .getRepository(RejectionCategory)
        .find({ where: { projectId: id }, order: { position: 'ASC', name: 'ASC' } }),
      this.ds
        .getRepository(ChecklistItem)
        .find({ where: { projectId: id }, order: { position: 'ASC' } }),
      this.ds.query(
        `SELECT COUNT(*)::int AS n FROM sites WHERE project_id = $1 AND deleted_at IS NULL`,
        [id],
      ),
      this.attachmentFields(id),
    ]);
    const targetCounts: { target_id: string; n: number }[] = await this.ds.query(
      `SELECT target_id, COUNT(*)::int AS n FROM sites WHERE project_id = $1 AND deleted_at IS NULL AND target_id IS NOT NULL GROUP BY target_id`,
      [id],
    );
    const perTarget = new Map(targetCounts.map((t) => [t.target_id, t.n]));
    return {
      ...projectView(project),
      siteCount: siteCount[0]?.n ?? 0,
      pipeline: prices ? pipeline : pipeline.map(({ priceCents: _price, ...step }) => step),
      targets: targets.map((t) => ({
        id: t.id,
        month: t.month,
        siteCount: perTarget.get(t.id) ?? 0,
      })),
      rejectionCategories: categories.map((c) => ({ id: c.id, label: c.name, active: c.active })),
      attachmentFields: fields,
      checklist: checklist.map((c) => ({
        id: c.id,
        deliverableTypeId: c.deliverableTypeId,
        label: c.label,
        active: c.active,
      })),
    };
  }

  async pipeline(projectId: string, manager?: EntityManager) {
    const rows = await (manager ?? this.ds.manager).getRepository(ProjectDeliverable).find({
      where: { projectId },
      relations: { deliverableType: true },
      order: { position: 'ASC' },
    });
    return rows.map((r) => ({
      id: r.id,
      deliverableTypeId: r.deliverableTypeId,
      code: r.deliverableType!.code,
      name: r.deliverableType!.name,
      position: r.position,
      slaBusinessDays: r.slaBusinessDays,
      priceCents: r.priceCents,
      aiReviewEnabled: r.aiReviewEnabled,
      aiReviewCapable: r.deliverableType!.aiReviewCapable,
      parallelWithPrevious: r.parallelWithPrevious,
    }));
  }

  async create(dto: CreateProjectDto) {
    try {
      const id = await withTransaction(this.ds, async (manager) => {
        const project = await manager.getRepository(Project).save(
          manager.getRepository(Project).create({
            name: dto.name,
            nickname: dto.nickname,
            clientName: dto.clientName,
            vendorName: dto.vendorName ?? null,
            startDate: dto.startDate ?? null,
            endDate: dto.endDate ?? null,
            confidential: dto.confidential ?? false,
            dependencyTrigger: dto.dependencyTrigger,
            notes: dto.notes ?? null,
            active: true,
          }),
        );
        const pipeline = dto.pipeline ?? (await this.defaultPipeline(manager));
        await this.writePipeline(manager, project.id, pipeline);
        await manager.getRepository(RejectionCategory).insert(
          DEFAULT_REJECTION_CATEGORIES.map((name, position) => ({
            projectId: project.id,
            name,
            position,
            active: true,
          })),
        );
        await this.audit.record(
          'project.create',
          'project',
          project.id,
          { name: project.name },
          manager,
        );
        return project.id;
      });
      return this.get(id);
    } catch (error) {
      throw this.mapUnique(error);
    }
  }

  async update(id: string, dto: UpdateProjectDto) {
    await this.ensureExists(id);
    const patch: Partial<Project> = {};
    for (const key of [
      'name',
      'nickname',
      'clientName',
      'vendorName',
      'startDate',
      'endDate',
      'confidential',
      'active',
      'dependencyTrigger',
      'notes',
    ] as const) {
      if (dto[key] !== undefined) (patch as Record<string, unknown>)[key] = dto[key];
    }
    try {
      await withTransaction(this.ds, async (manager) => {
        if (Object.keys(patch).length) await manager.getRepository(Project).update(id, patch);
        // The dependency trigger decides which successors are unblocked.
        if (patch.dependencyTrigger) await this.sync.syncProject(manager, id);
        await this.audit.record(
          'project.update',
          'project',
          id,
          { fields: Object.keys(patch) },
          manager,
        );
      });
    } catch (error) {
      throw this.mapUnique(error);
    }
    return this.get(id);
  }

  /** Replaces the ordered pipeline. Activities follow (created / removed when untouched). */
  async setPipeline(id: string, items: PipelineItemDto[]) {
    await withTransaction(this.ds, async (manager) => {
      await this.ensureExists(id, manager);
      await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `project:${id}`,
      ]);
      await this.writePipeline(manager, id, items);
      await this.sync.syncProject(manager, id);
      await this.audit.record(
        'project.pipeline',
        'project',
        id,
        {
          items: items.map((i) => ({
            t: i.deliverableTypeId,
            sla: i.slaBusinessDays,
            price: i.priceCents,
            ai: i.aiReviewEnabled,
            par: i.parallelWithPrevious,
          })),
        },
        manager,
      );
    });
    return this.get(id);
  }

  private async defaultPipeline(manager: EntityManager): Promise<PipelineItemDto[]> {
    const types = await manager
      .getRepository(DeliverableType)
      .find({ where: { code: In(DEFAULT_PIPELINE.map((d) => d.code)) } });
    const byCode = new Map(types.map((t) => [t.code, t.id]));
    const items: PipelineItemDto[] = [];
    for (const d of DEFAULT_PIPELINE) {
      const deliverableTypeId = byCode.get(d.code);
      if (deliverableTypeId)
        items.push({
          deliverableTypeId,
          slaBusinessDays: d.slaBusinessDays,
          ...(d.parallelWithPrevious && { parallelWithPrevious: true }),
        });
    }
    if (!items.length)
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'Escolha os documentos do pipeline do projeto.',
      );
    return items;
  }

  private async writePipeline(manager: EntityManager, projectId: string, items: PipelineItemDto[]) {
    const ids = items.map((i) => i.deliverableTypeId);
    if (new Set(ids).size !== ids.length)
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'Um documento aparece duas vezes no pipeline.',
      );
    const types = await manager.getRepository(DeliverableType).findBy({ id: In(ids) });
    if (types.length !== ids.length)
      throw new BusinessException(CommonErrorCodes.VALIDATION_FAILED, 'Documento não encontrado.');

    const repo = manager.getRepository(ProjectDeliverable);
    const current = await repo.find({ where: { projectId } });
    const removed = current.filter((c) => !ids.includes(c.deliverableTypeId));
    if (removed.length) {
      // Only deliverables whose activities never started can leave the pipeline.
      const started: { n: number }[] = await manager.query(
        `SELECT COUNT(*)::int AS n FROM activities
          WHERE project_deliverable_id = ANY($1) AND deleted_at IS NULL
            AND state NOT IN ('BLOCKED', 'ON_HOLD', 'TODO')`,
        [removed.map((r) => r.id)],
      );
      if ((started[0]?.n ?? 0) > 0)
        throw new BusinessException(
          CommonErrorCodes.PIPELINE_DELIVERABLE_IN_USE,
          'Não é possível tirar do pipeline um documento que já tem atividades em andamento.',
        );
      await manager.query(
        `UPDATE activities SET deleted_at = now() WHERE project_deliverable_id = ANY($1) AND deleted_at IS NULL`,
        [removed.map((r) => r.id)],
      );
      await repo.delete(removed.map((r) => r.id));
    }
    // Two passes avoid transient position clashes.
    for (const [i, item] of items.entries()) {
      const existing = current.find((c) => c.deliverableTypeId === item.deliverableTypeId);
      if (existing)
        await repo.update(existing.id, {
          position: 1000 + i,
          slaBusinessDays: item.slaBusinessDays,
          ...(item.priceCents !== undefined && { priceCents: item.priceCents }),
          ...(item.aiReviewEnabled !== undefined && { aiReviewEnabled: item.aiReviewEnabled }),
          ...(item.parallelWithPrevious !== undefined && {
            parallelWithPrevious: item.parallelWithPrevious,
          }),
        });
      else
        await repo.insert({
          projectId,
          deliverableTypeId: item.deliverableTypeId,
          position: 1000 + i,
          slaBusinessDays: item.slaBusinessDays,
          priceCents: item.priceCents ?? 0,
          // Born on for the AI capable activity types (spec §6.1); harmless without premises (the gate
          // also requires them).
          aiReviewEnabled:
            item.aiReviewEnabled ??
            types.find((t) => t.id === item.deliverableTypeId)?.aiReviewCapable ??
            false,
          parallelWithPrevious: item.parallelWithPrevious ?? false,
        });
    }
    await manager.query(
      `UPDATE project_deliverables SET position = position - 1000 WHERE project_id = $1 AND position >= 1000`,
      [projectId],
    );
  }

  // --- targets ---
  async addTarget(projectId: string, dto: TargetDto) {
    await this.ensureExists(projectId);
    const repo = this.ds.getRepository(Target);
    const existing = await repo.findOneBy({ projectId, month: dto.month });
    if (existing) return { id: existing.id, month: existing.month };
    const t = await repo.save(repo.create({ projectId, month: dto.month }));
    await this.audit.record('target.create', 'target', t.id, { projectId, month: t.month });
    return { id: t.id, month: t.month };
  }

  async removeTarget(projectId: string, targetId: string) {
    const used: { n: number }[] = await this.ds.query(
      `SELECT COUNT(*)::int AS n FROM sites WHERE target_id = $1 AND deleted_at IS NULL`,
      [targetId],
    );
    if ((used[0]?.n ?? 0) > 0)
      throw new BusinessException(
        CommonErrorCodes.TARGET_IN_USE,
        'Esta meta tem sites. Mude a meta desses sites antes de removê-la.',
      );
    const res = await this.ds.getRepository(Target).delete({ id: targetId, projectId });
    if (!res.affected) throw new ResourceNotFoundException('Meta');
    await this.audit.record('target.delete', 'target', targetId, { projectId });
  }

  attachmentFields(projectId: string) {
    return this.ds
      .getRepository(AttachmentField)
      .find({ where: { projectId }, order: { position: 'ASC', name: 'ASC' } })
      .then((rows) => rows.map((f) => ({ id: f.id, label: f.name, active: f.active })));
  }

  /** Named slots of the input package. Fields in use are deactivated, never deleted. */
  async setAttachmentFields(projectId: string, dto: NamedListDto) {
    await withTransaction(this.ds, async (manager) => {
      await this.ensureExists(projectId, manager);
      const repo = manager.getRepository(AttachmentField);
      const current = await repo.findBy({ projectId });
      for (const [position, item] of dto.items.entries()) {
        const existing = item.id ? current.find((c) => c.id === item.id) : undefined;
        if (existing)
          await repo.update(existing.id, {
            name: item.label,
            position,
            active: item.active ?? true,
          });
        else
          await repo.insert({ projectId, name: item.label, position, active: item.active ?? true });
      }
      const kept = new Set(dto.items.map((i) => i.id).filter(Boolean));
      for (const c of current) if (!kept.has(c.id)) await repo.update(c.id, { active: false });
      await this.audit.record(
        'project.attachment_fields',
        'project',
        projectId,
        undefined,
        manager,
      );
    }).catch((e) => {
      throw isUniqueViolation(e)
        ? new ConflictException(CommonErrorCodes.CONFLICT, 'Há campos de anexo com o mesmo nome.')
        : e;
    });
    return this.get(projectId);
  }

  // --- rejection categories / checklists ---
  async setRejectionCategories(projectId: string, dto: NamedListDto) {
    await withTransaction(this.ds, async (manager) => {
      await this.ensureExists(projectId, manager);
      const repo = manager.getRepository(RejectionCategory);
      const current = await repo.findBy({ projectId });
      for (const [position, item] of dto.items.entries()) {
        const existing = item.id ? current.find((c) => c.id === item.id) : undefined;
        if (existing)
          await repo.update(existing.id, {
            name: item.label,
            position,
            active: item.active ?? true,
          });
        else
          await repo.insert({ projectId, name: item.label, position, active: item.active ?? true });
      }
      // Categories are referenced by reviews: missing ones are deactivated, never deleted.
      const kept = new Set(dto.items.map((i) => i.id).filter(Boolean));
      for (const c of current) if (!kept.has(c.id)) await repo.update(c.id, { active: false });
      await this.audit.record(
        'project.rejection_categories',
        'project',
        projectId,
        undefined,
        manager,
      );
    }).catch((e) => {
      throw isUniqueViolation(e)
        ? new ConflictException(CommonErrorCodes.CONFLICT, 'Há categorias com o mesmo nome.')
        : e;
    });
    return this.get(projectId);
  }

  async setChecklist(projectId: string, deliverableTypeId: string, dto: NamedListDto) {
    await withTransaction(this.ds, async (manager) => {
      await this.ensureExists(projectId, manager);
      const repo = manager.getRepository(ChecklistItem);
      const current = await repo.findBy({ projectId, deliverableTypeId });
      for (const [position, item] of dto.items.entries()) {
        const existing = item.id ? current.find((c) => c.id === item.id) : undefined;
        if (existing)
          await repo.update(existing.id, {
            label: item.label,
            position,
            active: item.active ?? true,
          });
        else
          await repo.insert({
            projectId,
            deliverableTypeId,
            label: item.label,
            position,
            active: item.active ?? true,
          });
      }
      const kept = new Set(dto.items.map((i) => i.id).filter(Boolean));
      for (const c of current) if (!kept.has(c.id)) await repo.update(c.id, { active: false });
      await this.audit.record(
        'project.checklist',
        'project',
        projectId,
        { deliverableTypeId },
        manager,
      );
    });
    return this.get(projectId);
  }

  private mapUnique(error: unknown) {
    if (isUniqueViolation(error))
      return new ConflictException(
        CommonErrorCodes.CONFLICT,
        'Já existe um projeto com este nome.',
      );
    return error;
  }
}
