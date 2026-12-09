import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  ConflictException,
  ResourceNotFoundException,
  ValidationException,
} from '../../common/exceptions';
import { isUniqueViolation, withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import {
  DeliverableTypeDto,
  HolidayDto,
  ScopeDto,
  SettingsDto,
  UpdateDeliverableTypeDto,
  UpdateScopeDto,
} from './dto/catalog.dto';
import { AppSetting, DeliverableType, Holiday, Scope } from './entities/catalog.entities';

const scopeView = (s: Scope) => ({ id: s.id, name: s.name, active: s.active });
const typeView = (t: DeliverableType) => ({
  id: t.id,
  code: t.code,
  name: t.name,
  active: t.active,
  aiReviewCapable: t.aiReviewCapable,
  aiFileExtensions: t.aiFileExtensions,
  aiReportSheets: t.aiReportSheets,
  aiDocumentDescription: t.aiDocumentDescription,
});

/** Rows of `project_deliverables` of a type whose project has ready premises. */
const WITH_PREMISES = `project_id IN (SELECT fp.project_id FROM files fp WHERE fp.kind = 'PREMISES'
                             AND fp.status = 'READY' AND fp.deleted_at IS NULL
                             AND fp.project_id IS NOT NULL)`;

@Injectable()
export class CatalogService {
  private holidayCache: { at: number; set: Set<string> } | null = null;

  constructor(
    @InjectRepository(Scope) private readonly scopes: Repository<Scope>,
    @InjectRepository(DeliverableType) private readonly types: Repository<DeliverableType>,
    @InjectRepository(Holiday) private readonly holidays: Repository<Holiday>,
    @InjectRepository(AppSetting) private readonly settingsRepo: Repository<AppSetting>,
    private readonly audit: AuditService,
    @InjectDataSource() private readonly ds: DataSource,
  ) {}

  // --- scopes ---
  async listScopes() {
    return {
      items: (await this.scopes.find({ order: { active: 'DESC', name: 'ASC' } })).map(scopeView),
    };
  }

  async createScope(dto: ScopeDto) {
    try {
      const s = await this.scopes.save(
        this.scopes.create({ name: dto.name, active: dto.active ?? true }),
      );
      await this.audit.record('scope.create', 'scope', s.id, { name: s.name });
      return scopeView(s);
    } catch (e) {
      throw this.unique(e, 'Já existe um escopo com este nome.');
    }
  }

  async updateScope(id: string, dto: UpdateScopeDto) {
    if (!(await this.scopes.existsBy({ id }))) throw new ResourceNotFoundException('Escopo');
    const patch: Partial<Scope> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.active !== undefined) patch.active = dto.active;
    try {
      if (Object.keys(patch).length) await this.scopes.update(id, patch);
    } catch (e) {
      throw this.unique(e, 'Já existe um escopo com este nome.');
    }
    await this.audit.record('scope.update', 'scope', id, { fields: Object.keys(patch) });
    return scopeView(await this.scopes.findOneByOrFail({ id }));
  }

  // --- deliverable types ---
  async listDeliverableTypes() {
    return {
      items: (await this.types.find({ order: { active: 'DESC', name: 'ASC' } })).map(typeView),
    };
  }

  async createDeliverableType(dto: DeliverableTypeDto) {
    const ai = this.aiState(dto);
    try {
      const t = await this.types.save(
        this.types.create({ code: dto.code, name: dto.name, active: true, ...ai }),
      );
      await this.audit.record('deliverable_type.create', 'deliverable_type', t.id, {
        code: t.code,
      });
      return typeView(t);
    } catch (e) {
      throw this.unique(e, 'Já existe um documento com este código.');
    }
  }

  async updateDeliverableType(id: string, dto: UpdateDeliverableTypeDto) {
    const current = await this.types.findOneBy({ id });
    if (!current) throw new ResourceNotFoundException('Documento');
    const patch: Partial<DeliverableType> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.active !== undefined) patch.active = dto.active;
    if (dto.aiReviewCapable !== undefined) patch.aiReviewCapable = dto.aiReviewCapable;
    if (dto.aiFileExtensions !== undefined) patch.aiFileExtensions = dto.aiFileExtensions;
    if (dto.aiReportSheets !== undefined) patch.aiReportSheets = dto.aiReportSheets;
    if (dto.aiDocumentDescription !== undefined)
      patch.aiDocumentDescription = dto.aiDocumentDescription?.trim() || null;
    // Validates the resulting state, so the user gets the friendly message (not a DB error).
    this.aiState({ ...current, ...patch });

    await withTransaction(this.ds, async (manager) => {
      if (Object.keys(patch).length) await manager.getRepository(DeliverableType).update(id, patch);
      let changed = 0;
      if (
        patch.aiReviewCapable !== undefined &&
        patch.aiReviewCapable !== current.aiReviewCapable
      ) {
        // Turning on follows the "born on" rule (premises ready); turning off clears every project.
        const res: [unknown[], number] = await manager.query(
          patch.aiReviewCapable
            ? `UPDATE project_deliverables SET ai_review_enabled = true
                WHERE deliverable_type_id = $1 AND NOT ai_review_enabled AND ${WITH_PREMISES}`
            : `UPDATE project_deliverables SET ai_review_enabled = false
                WHERE deliverable_type_id = $1 AND ai_review_enabled`,
          [id],
        );
        changed = res[1];
      }
      await this.audit.record(
        'deliverable_type.update',
        'deliverable_type',
        id,
        { fields: Object.keys(patch), aiProjectsChanged: changed },
        manager,
      );
      return changed;
    });
    return typeView(await this.types.findOneByOrFail({ id }));
  }

  /** Projects and open tasks that start requiring the pre-review if the type is turned on. */
  async aiImpact(id: string) {
    if (!(await this.types.existsBy({ id }))) throw new ResourceNotFoundException('Documento');
    const [row]: { projects: number; open_tasks: number }[] = await this.ds.query(
      `SELECT (SELECT count(DISTINCT pd.project_id) FROM project_deliverables pd
                WHERE pd.deliverable_type_id = $1 AND pd.${WITH_PREMISES})::int AS projects,
              (SELECT count(*) FROM activities a
                 JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
                WHERE pd.deliverable_type_id = $1 AND pd.${WITH_PREMISES}
                  AND a.first_delivered_at IS NULL AND a.deleted_at IS NULL
                  AND a.state NOT IN ('NOT_APPLICABLE', 'PRE_COMPLETED'))::int AS open_tasks`,
      [id],
    );
    return { projects: row.projects, openTasks: row.open_tasks };
  }

  /** The AI fields of a type; a capable type needs an extension and a description. */
  private aiState(
    s: Partial<
      Pick<
        DeliverableType,
        'aiReviewCapable' | 'aiFileExtensions' | 'aiReportSheets' | 'aiDocumentDescription'
      >
    >,
  ) {
    const state = {
      aiReviewCapable: s.aiReviewCapable ?? false,
      aiFileExtensions: s.aiFileExtensions ?? [],
      aiReportSheets: s.aiReportSheets ?? [],
      aiDocumentDescription: s.aiDocumentDescription?.trim() || null,
    };
    if (state.aiReviewCapable) {
      const errors: Record<string, string[]> = {};
      if (!state.aiFileExtensions.length)
        errors.aiFileExtensions = ['Escolha ao menos uma extensão.'];
      if (!state.aiDocumentDescription)
        errors.aiDocumentDescription = ['Explique o documento para a IA.'];
      if (Object.keys(errors).length) throw new ValidationException(errors);
    }
    return state;
  }

  // --- holidays ---
  async listHolidays() {
    return { items: await this.holidays.find({ order: { date: 'ASC' } }) };
  }

  async addHoliday(dto: HolidayDto) {
    await this.holidays.upsert({ date: dto.date, name: dto.name }, ['date']);
    this.holidayCache = null;
    await this.audit.record('holiday.upsert', 'holiday', dto.date, { name: dto.name });
    return { date: dto.date, name: dto.name };
  }

  async removeHoliday(date: string) {
    await this.holidays.delete({ date });
    this.holidayCache = null;
    await this.audit.record('holiday.delete', 'holiday', date);
  }

  /** Holiday set for business-day math (cached briefly per instance). */
  async holidaySet(): Promise<Set<string>> {
    if (this.holidayCache && Date.now() - this.holidayCache.at < 60_000)
      return this.holidayCache.set;
    const rows = await this.holidays.find({ select: ['date'] });
    const set = new Set(rows.map((r) => r.date));
    this.holidayCache = { at: Date.now(), set };
    return set;
  }

  // --- settings ---
  async settings(): Promise<AppSetting> {
    const row = await this.settingsRepo.findOneBy({ id: 1 });
    if (row) return row;
    await this.settingsRepo.insert({ id: 1 });
    return this.settingsRepo.findOneByOrFail({ id: 1 });
  }

  async settingsView() {
    const s = await this.settings();
    return {
      allowedExtensions: s.allowedExtensions,
      deadlineWarningDays: s.deadlineWarningDays,
      dailyDigestEnabled: s.dailyDigestEnabled,
    };
  }

  async updateSettings(dto: SettingsDto) {
    await this.settings();
    const patch: Partial<AppSetting> = {};
    if (dto.allowedExtensions !== undefined) patch.allowedExtensions = dto.allowedExtensions;
    if (dto.deadlineWarningDays !== undefined) patch.deadlineWarningDays = dto.deadlineWarningDays;
    if (dto.dailyDigestEnabled !== undefined) patch.dailyDigestEnabled = dto.dailyDigestEnabled;
    if (Object.keys(patch).length)
      await this.settingsRepo.update(1, { ...patch, updatedAt: new Date() });
    await this.audit.record('settings.update', 'settings', '1', { fields: Object.keys(patch) });
    return this.settingsView();
  }

  private unique(error: unknown, message: string) {
    return isUniqueViolation(error)
      ? new ConflictException(CommonErrorCodes.CONFLICT, message)
      : error;
  }
}
