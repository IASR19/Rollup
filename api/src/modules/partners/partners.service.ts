import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
} from '../../common/exceptions';
import { UserRole } from '../../common/types/cls-user';
import { isUniqueViolation, withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { AccessLinksService } from '../users/access-links.service';
import { User } from '../users/entities/user.entity';
import { UserTokenPurpose } from '../users/entities/user-token.entity';
import {
  CreateCompanyDto,
  CreatePartnerDto,
  UpdateCompanyDto,
  UpdatePartnerDto,
} from './dto/partner.dto';
import { Company } from './entities/company.entity';
import { Partner } from './entities/partner.entity';

interface ExecutorRow {
  id: string;
  name: string;
  document: string | null;
  contact_phone: string | null;
  notes: string | null;
  active: boolean;
  created_at: Date;
  company_id: string | null;
  company_name: string | null;
  company_document: string | null;
  user_id: string | null;
  email: string | null;
  user_active: boolean | null;
  has_password: boolean | null;
  locked: boolean | null;
  last_login_at: Date | null;
}

function executorView(r: ExecutorRow) {
  const status = !r.user_id
    ? null
    : !r.user_active
      ? 'INACTIVE'
      : !r.has_password
        ? 'PENDING'
        : r.locked
          ? 'LOCKED'
          : 'ACTIVE';
  return {
    id: r.id,
    name: r.name,
    document: r.document,
    company: r.company_id
      ? { id: r.company_id, name: r.company_name, document: r.company_document }
      : null,
    contactPhone: r.contact_phone,
    notes: r.notes,
    active: r.active,
    login: r.user_id
      ? { userId: r.user_id, email: r.email, status, lastLoginAt: r.last_login_at }
      : null,
    createdAt: r.created_at,
  };
}

/** Executors (the PARTNER role: people activities are assigned to) and the optional companies. */
@Injectable()
export class PartnersService {
  constructor(
    @InjectRepository(Partner) private readonly partners: Repository<Partner>,
    @InjectRepository(Company) private readonly companies: Repository<Company>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly links: AccessLinksService,
    private readonly audit: AuditService,
  ) {}

  private rows(where: string, params: unknown[], manager: EntityManager = this.ds.manager) {
    return manager.query<ExecutorRow[]>(
      `SELECT p.id, p.name, p.document, p.contact_phone, p.notes, p.active, p.created_at,
              c.id AS company_id, c.name AS company_name, c.document AS company_document,
              u.id AS user_id, u.email, u.active AS user_active,
              (u.password_hash IS NOT NULL) AS has_password,
              (u.locked_until IS NOT NULL AND u.locked_until > now()) AS locked, u.last_login_at
         FROM partners p
         LEFT JOIN companies c ON c.id = p.company_id
         LEFT JOIN users u ON u.partner_id = p.id
        WHERE ${where}
        ORDER BY p.active DESC, p.name ASC`,
      params,
    );
  }

  async list() {
    return { items: (await this.rows('true', [])).map(executorView) };
  }

  async get(id: string, manager?: EntityManager) {
    const [row] = await this.rows('p.id = $1', [id], manager);
    if (!row) throw new ResourceNotFoundException('Executor');
    return executorView(row);
  }

  /** What the executor sees about themselves — nothing administrative. */
  async own(partnerId: string) {
    const partner = await this.partners.findOne({
      where: { id: partnerId },
      relations: { company: true },
    });
    if (!partner) throw new ResourceNotFoundException('Executor');
    return { id: partner.id, name: partner.name, companyName: partner.company?.name ?? null };
  }

  private async assertCompany(manager: EntityManager, companyId: string | null | undefined) {
    if (!companyId) return;
    const company = await manager.getRepository(Company).findOneBy({ id: companyId });
    if (!company || !company.active)
      throw new BusinessException(
        CommonErrorCodes.COMPANY_INACTIVE,
        'Empresa não encontrada ou inativa.',
      );
  }

  async create(dto: CreatePartnerDto) {
    try {
      const { partnerId, user, link } = await withTransaction(this.ds, async (manager) => {
        await this.assertCompany(manager, dto.companyId);
        const partner = await manager.getRepository(Partner).save(
          manager.getRepository(Partner).create({
            name: dto.name,
            document: dto.document ?? null,
            companyId: dto.companyId ?? null,
            contactPhone: dto.contactPhone ?? null,
            notes: dto.notes ?? null,
            active: true,
          }),
        );
        const users = manager.getRepository(User);
        const created = await users.save(
          users.create({
            name: dto.name,
            email: dto.email,
            role: UserRole.PARTNER,
            partnerId: partner.id,
            active: true,
            passwordHash: null,
          }),
        );
        const issued = await this.links.issue(manager, created, UserTokenPurpose.INVITE);
        await this.audit.record(
          'partner.create',
          'partner',
          partner.id,
          { name: partner.name, companyId: partner.companyId },
          manager,
        );
        return { partnerId: partner.id, user: created, link: issued };
      });
      const accessLink = await this.links.deliver(user, link);
      return { executor: await this.get(partnerId), accessLink };
    } catch (error) {
      throw this.mapUnique(error);
    }
  }

  async update(id: string, dto: UpdatePartnerDto) {
    if (!(await this.partners.existsBy({ id }))) throw new ResourceNotFoundException('Executor');
    const patch: Partial<Partner> = {};
    for (const key of ['name', 'document', 'companyId', 'contactPhone', 'notes', 'active'] as const)
      if (dto[key] !== undefined) (patch as Record<string, unknown>)[key] = dto[key];
    try {
      await withTransaction(this.ds, async (manager) => {
        if (dto.companyId) await this.assertCompany(manager, dto.companyId);
        if (Object.keys(patch).length) await manager.getRepository(Partner).update(id, patch);
        // The login mirrors the executor's name and e-mail.
        const userPatch: Partial<User> = {};
        if (dto.name !== undefined) userPatch.name = dto.name;
        if (dto.email !== undefined) userPatch.email = dto.email;
        if (Object.keys(userPatch).length)
          await manager.getRepository(User).update({ partnerId: id }, userPatch);
        // Deactivating the executor ends their sessions right away.
        if (dto.active === false)
          await manager.getRepository(User).increment({ partnerId: id }, 'tokenVersion', 1);
        await this.audit.record(
          'partner.update',
          'partner',
          id,
          { fields: Object.keys(dto) },
          manager,
        );
      });
    } catch (error) {
      throw this.mapUnique(error);
    }
    return this.get(id);
  }

  private mapUnique(error: unknown) {
    if (!isUniqueViolation(error)) return error;
    const constraint = (error as { driverError?: { constraint?: string } }).driverError?.constraint;
    if (constraint === 'UQ_users_email')
      return new ConflictException(
        CommonErrorCodes.USER_EMAIL_TAKEN,
        'Já existe um usuário com este e-mail.',
      );
    if (constraint === 'UQ_companies_document')
      return new ConflictException(
        CommonErrorCodes.COMPANY_DOCUMENT_TAKEN,
        'Já existe uma empresa com este CNPJ.',
      );
    return new ConflictException(
      CommonErrorCodes.PARTNER_DOCUMENT_TAKEN,
      'Já existe um executor com este CNPJ/CPF.',
    );
  }

  // --- companies ---

  async listCompanies() {
    const rows = await this.ds.query<
      {
        id: string;
        name: string;
        document: string | null;
        notes: string | null;
        active: boolean;
        executors: number;
      }[]
    >(
      `SELECT c.id, c.name, c.document, c.notes, c.active,
              (SELECT COUNT(*)::int FROM partners p WHERE p.company_id = c.id AND p.active) AS executors
         FROM companies c
        ORDER BY c.active DESC, c.name ASC`,
    );
    return { items: rows };
  }

  async createCompany(dto: CreateCompanyDto) {
    try {
      const company = await this.companies.save(
        this.companies.create({
          name: dto.name,
          document: dto.document ?? null,
          notes: dto.notes ?? null,
          active: true,
        }),
      );
      await this.audit.record('company.create', 'company', company.id, { name: company.name });
      return company;
    } catch (error) {
      throw this.mapUnique(error);
    }
  }

  async updateCompany(id: string, dto: UpdateCompanyDto) {
    if (!(await this.companies.existsBy({ id }))) throw new ResourceNotFoundException('Empresa');
    const patch: Partial<Company> = {};
    for (const key of ['name', 'document', 'notes', 'active'] as const)
      if (dto[key] !== undefined) (patch as Record<string, unknown>)[key] = dto[key];
    try {
      if (Object.keys(patch).length) await this.companies.update(id, patch);
    } catch (error) {
      throw this.mapUnique(error);
    }
    await this.audit.record('company.update', 'company', id, { fields: Object.keys(patch) });
    return this.companies.findOneByOrFail({ id });
  }
}
