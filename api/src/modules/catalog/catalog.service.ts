import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { ConflictException, ResourceNotFoundException } from '../../common/exceptions';
import { isUniqueViolation } from '../../shared/helpers/transaction';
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
});

@Injectable()
export class CatalogService {
  private holidayCache: { at: number; set: Set<string> } | null = null;

  constructor(
    @InjectRepository(Scope) private readonly scopes: Repository<Scope>,
    @InjectRepository(DeliverableType) private readonly types: Repository<DeliverableType>,
    @InjectRepository(Holiday) private readonly holidays: Repository<Holiday>,
    @InjectRepository(AppSetting) private readonly settingsRepo: Repository<AppSetting>,
    private readonly audit: AuditService,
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
    try {
      const t = await this.types.save(
        this.types.create({ code: dto.code, name: dto.name, active: true }),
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
    if (!(await this.types.existsBy({ id }))) throw new ResourceNotFoundException('Documento');
    const patch: Partial<DeliverableType> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.active !== undefined) patch.active = dto.active;
    if (Object.keys(patch).length) await this.types.update(id, patch);
    await this.audit.record('deliverable_type.update', 'deliverable_type', id, {
      fields: Object.keys(patch),
    });
    return typeView(await this.types.findOneByOrFail({ id }));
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
