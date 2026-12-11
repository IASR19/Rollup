import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  AppException,
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
} from '../../common/exceptions';
import { UserRole } from '../../common/types/cls-user';
import { generateTemporaryPassword } from '../../shared/helpers/password';
import { isUniqueViolation, withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import { User } from '../users/entities/user.entity';
import { BCRYPT_ROUNDS } from '../users/users.service';
import {
  CreateCompanyDto,
  CreatePartnerDto,
  CreateSignupLinkDto,
  LinkProjectExecutorsDto,
  SetPartnerProjectsDto,
  SignupDto,
  UpdateCompanyDto,
  UpdatePartnerDto,
} from './dto/partner.dto';
import { Company } from './entities/company.entity';
import { Partner } from './entities/partner.entity';
import { ProjectPartner } from './entities/project-partner.entity';
import { SignupLink } from './entities/signup-link.entity';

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
  must_change_password: boolean | null;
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
          : r.must_change_password
            ? 'TEMPORARY'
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
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    config: ConfigService,
  ) {
    this.appUrl = (config.get<string>('APP_URL') || 'http://localhost:5173').replace(/\/+$/, '');
  }

  private readonly appUrl: string;

  private rows(where: string, params: unknown[], manager: EntityManager = this.ds.manager) {
    return manager.query<ExecutorRow[]>(
      `SELECT p.id, p.name, p.document, p.contact_phone, p.notes, p.active, p.created_at,
              c.id AS company_id, c.name AS company_name, c.document AS company_document,
              u.id AS user_id, u.email, u.active AS user_active,
              (u.password_hash IS NOT NULL) AS has_password, u.must_change_password,
              (u.locked_until IS NOT NULL AND u.locked_until > now()) AS locked, u.last_login_at
         FROM partners p
         LEFT JOIN companies c ON c.id = p.company_id
         LEFT JOIN users u ON u.partner_id = p.id AND u.deleted_at IS NULL
        WHERE p.deleted_at IS NULL AND ${where}
        ORDER BY p.active DESC, p.name ASC`,
      params,
    );
  }

  /**
   * Projects each executor can open: the ones the admin linked them to and the ones where they
   * have a task (either gives access to the project's auxiliary documents and the Rollup Bot).
   */
  private async projectsOf(partnerIds: string[], manager: EntityManager = this.ds.manager) {
    type Row = { partner_id: string; id: string; name: string; active: boolean };
    const [linked, viaTasks]: [Row[], Row[]] = await Promise.all([
      manager.query(
        `SELECT pp.partner_id, pr.id, pr.name, pr.active FROM project_partners pp
           JOIN projects pr ON pr.id = pp.project_id AND pr.deleted_at IS NULL
          WHERE pp.partner_id = ANY($1) ORDER BY pr.name`,
        [partnerIds],
      ),
      manager.query(
        `SELECT DISTINCT a.partner_id, pr.id, pr.name, pr.active FROM activities a
           JOIN projects pr ON pr.id = a.project_id AND pr.deleted_at IS NULL
          WHERE a.partner_id = ANY($1) AND a.deleted_at IS NULL ORDER BY pr.name`,
        [partnerIds],
      ),
    ]);
    const pick = (rows: Row[], id: string) =>
      rows
        .filter((r) => r.partner_id === id)
        .map((r) => ({ id: r.id, name: r.name, active: r.active }));
    return (id: string) => ({ linked: pick(linked, id), viaTasks: pick(viaTasks, id) });
  }

  async list() {
    const rows = await this.rows('true', []);
    const projects = await this.projectsOf(rows.map((r) => r.id));
    return { items: rows.map((r) => ({ ...executorView(r), projects: projects(r.id) })) };
  }

  async get(id: string, manager?: EntityManager) {
    const [row] = await this.rows('p.id = $1', [id], manager);
    if (!row) throw new ResourceNotFoundException('Executor');
    const projects = await this.projectsOf([id], manager);
    return { ...executorView(row), projects: projects(id) };
  }

  /**
   * Replaces the projects the executor is linked to (access without a task). Newly linked ones are
   * told in-app and by e-mail where to find the project's documents.
   */
  async setProjects(id: string, dto: SetPartnerProjectsDto) {
    const wanted = [...new Set(dto.projectIds)];
    const outbox: Outbox = [];
    await withTransaction(this.ds, async (manager) => {
      const partner: { id: string }[] = await manager.query(
        `SELECT id FROM partners WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!partner.length) throw new ResourceNotFoundException('Executor');
      const found: {
        id: string;
        name: string;
        nickname: string;
        confidential: boolean;
        active: boolean;
      }[] = await manager.query(
        `SELECT id, name, nickname, confidential, active FROM projects
            WHERE id = ANY($1) AND deleted_at IS NULL`,
        [wanted],
      );
      if (found.length !== wanted.length)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'Projeto não encontrado. Atualize a página e tente de novo.',
        );
      const current = new Set(
        (
          await manager.query<{ project_id: string }[]>(
            `SELECT project_id FROM project_partners WHERE partner_id = $1`,
            [id],
          )
        ).map((r) => r.project_id),
      );
      const added = found.filter((p) => !current.has(p.id));
      // An executor never sees an inactive project: linking one would promise access they lack.
      if (added.some((p) => !p.active))
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'Projeto inativo: o executor não vê projetos inativos. Reative o projeto antes de vincular.',
        );
      const removed = [...current].filter((p) => !wanted.includes(p));
      if (!added.length && !removed.length) return;
      if (removed.length)
        await manager.query(
          `DELETE FROM project_partners WHERE partner_id = $1 AND project_id = ANY($2)`,
          [id, removed],
        );
      if (added.length)
        await manager
          .getRepository(ProjectPartner)
          .insert(added.map((p) => ({ projectId: p.id, partnerId: id })));
      await this.audit.record(
        'partner.projects',
        'partner',
        id,
        { added: added.map((p) => p.id), removed },
        manager,
      );
      if (added.length) await this.notifyAccess(manager, id, added, outbox);
    });
    await this.notifications.flush(outbox);
    return this.get(id);
  }

  /** What the executor sees about themselves — nothing administrative. */
  /** Tells an executor which projects they can now open without a task. */
  private notifyAccess(
    manager: EntityManager,
    partnerId: string,
    added: { id: string; name: string; nickname: string; confidential: boolean }[],
    outbox: Outbox,
  ) {
    // Executors know a confidential project by its nickname only.
    const name = (p: (typeof added)[number]) => (p.confidential ? p.nickname : p.name);
    return this.notifications.notifyPartner(
      manager,
      partnerId,
      {
        kind: 'PROJECT_ACCESS',
        title:
          added.length === 1
            ? `Você agora tem acesso ao projeto ${name(added[0])}`
            : `Você agora tem acesso a ${added.length} projetos`,
        body: [
          ...(added.length > 1 ? added.map((p) => `• ${name(p)}`) : []),
          'Os templates, as premissas e os demais documentos de apoio estão em Docs auxiliares.',
        ].join('\n'),
        link: added.length === 1 ? `/parceiro/docs?projeto=${added[0].id}` : '/parceiro/docs',
      },
      outbox,
    );
  }

  private async projectForAccess(manager: EntityManager, projectId: string) {
    const [project]: {
      id: string;
      name: string;
      nickname: string;
      confidential: boolean;
      active: boolean;
    }[] = await manager.query(
      `SELECT id, name, nickname, confidential, active FROM projects
          WHERE id = $1 AND deleted_at IS NULL`,
      [projectId],
    );
    if (!project) throw new ResourceNotFoundException('Projeto');
    return project;
  }

  /**
   * Every executor seen from one project: who is linked to it, who has a task in it, and the
   * rest, so the admin can give access from the project's settings.
   */
  async projectExecutors(projectId: string) {
    await this.projectForAccess(this.ds.manager, projectId);
    const rows: {
      id: string;
      name: string;
      active: boolean;
      company_name: string | null;
      linked: boolean;
      via_tasks: boolean;
      has_login: boolean;
    }[] = await this.ds.query(
      `SELECT p.id, p.name, p.active, c.name AS company_name,
              EXISTS (SELECT 1 FROM project_partners pp
                       WHERE pp.project_id = $1 AND pp.partner_id = p.id) AS linked,
              EXISTS (SELECT 1 FROM activities a
                       WHERE a.project_id = $1 AND a.partner_id = p.id
                         AND a.deleted_at IS NULL) AS via_tasks,
              EXISTS (SELECT 1 FROM users u
                       WHERE u.partner_id = p.id AND u.deleted_at IS NULL
                         AND u.active) AS has_login
         FROM partners p
         LEFT JOIN companies c ON c.id = p.company_id
        WHERE p.deleted_at IS NULL
        ORDER BY p.name ASC`,
      [projectId],
    );
    return {
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        company: r.company_name,
        active: r.active,
        linked: r.linked,
        viaTasks: r.via_tasks,
        // Without a login nobody can use the access (often a namesake of the real executor).
        hasLogin: r.has_login,
      })),
    };
  }

  /** Links active executors to the project; each newly linked one is told, like setProjects. */
  async linkExecutors(projectId: string, dto: LinkProjectExecutorsDto, actorId: string) {
    const ids = [...new Set(dto.partnerIds)].sort();
    const outbox: Outbox = [];
    await withTransaction(this.ds, async (manager) => {
      const project = await this.projectForAccess(manager, projectId);
      if (!project.active)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'Projeto inativo: o executor não vê projetos inativos. Reative o projeto antes de vincular.',
        );
      // Same lock as setProjects (the executor row), taken in id order.
      const found: { id: string }[] = await manager.query(
        `SELECT id FROM partners WHERE id = ANY($1) AND deleted_at IS NULL AND active
          ORDER BY id FOR UPDATE`,
        [ids],
      );
      if (found.length !== ids.length)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'Executor não encontrado ou inativo. Atualize a página e tente de novo.',
        );
      const inserted: { partner_id: string }[] = await manager.query(
        `INSERT INTO project_partners (project_id, partner_id, created_by)
         SELECT $1, unnest($2::uuid[]), $3
         ON CONFLICT DO NOTHING RETURNING partner_id`,
        [projectId, ids, actorId],
      );
      if (!inserted.length) return;
      await this.audit.record(
        'project.executors',
        'project',
        projectId,
        { added: inserted.map((r) => r.partner_id) },
        manager,
      );
      for (const r of inserted) await this.notifyAccess(manager, r.partner_id, [project], outbox);
    });
    await this.notifications.flush(outbox);
    return this.projectExecutors(projectId);
  }

  /** Removes the link; access through the executor's own tasks stays. */
  async unlinkExecutor(projectId: string, partnerId: string) {
    await withTransaction(this.ds, async (manager) => {
      await this.projectForAccess(manager, projectId);
      await manager.query(
        `SELECT id FROM partners WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [partnerId],
      );
      const deleted: unknown[] = await manager.query(
        `DELETE FROM project_partners WHERE project_id = $1 AND partner_id = $2 RETURNING id`,
        [projectId, partnerId],
      );
      if (deleted.length)
        await this.audit.record(
          'project.executors',
          'project',
          projectId,
          { removed: [partnerId] },
          manager,
        );
    });
  }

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

  /**
   * Creates the executor and their login with a random temporary password, returned once so the
   * admin can hand it over; the person must change it at the first sign-in.
   */
  async create(dto: CreatePartnerDto) {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);
    try {
      const partnerId = await withTransaction(this.ds, async (manager) => {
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
        await users.save(
          users.create({
            name: dto.name,
            email: dto.email,
            role: UserRole.PARTNER,
            partnerId: partner.id,
            active: true,
            passwordHash,
            mustChangePassword: true,
          }),
        );
        await this.audit.record(
          'partner.create',
          'partner',
          partner.id,
          { name: partner.name, companyId: partner.companyId },
          manager,
        );
        return partner.id;
      });
      return { executor: await this.get(partnerId), temporaryPassword };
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

  // --- shared sign-up links ---

  private signupView(l: SignupLink & { companyName?: string | null }) {
    const now = Date.now();
    const status = l.revokedAt
      ? 'REVOKED'
      : l.expiresAt.getTime() <= now
        ? 'EXPIRED'
        : l.maxUses !== null && l.uses >= l.maxUses
          ? 'FULL'
          : 'ACTIVE';
    return {
      id: l.id,
      label: l.label,
      url: `${this.appUrl}/cadastro/${l.token}`,
      company: l.companyId ? { id: l.companyId, name: l.company?.name ?? null } : null,
      expiresAt: l.expiresAt,
      maxUses: l.maxUses,
      uses: l.uses,
      status,
      createdAt: l.createdAt,
    };
  }

  async listSignupLinks() {
    const links = await this.ds.getRepository(SignupLink).find({
      relations: { company: true },
      order: { createdAt: 'DESC' },
      take: 200,
    });
    return { items: links.map((l) => this.signupView(l)) };
  }

  async createSignupLink(dto: CreateSignupLinkDto) {
    const id = await withTransaction(this.ds, async (manager) => {
      await this.assertCompany(manager, dto.companyId);
      const repo = manager.getRepository(SignupLink);
      const link = await repo.save(
        repo.create({
          token: randomBytes(24).toString('base64url'),
          label: dto.label ?? null,
          companyId: dto.companyId ?? null,
          expiresAt: new Date(Date.now() + (dto.days ?? 7) * 86_400_000),
          maxUses: dto.maxUses ?? null,
          uses: 0,
          revokedAt: null,
        }),
      );
      await this.audit.record(
        'signup_link.create',
        'signup_link',
        link.id,
        { companyId: link.companyId, maxUses: link.maxUses, expiresAt: link.expiresAt },
        manager,
      );
      return link.id;
    });
    return this.signupLink(id);
  }

  private async signupLink(id: string) {
    const link = await this.ds
      .getRepository(SignupLink)
      .findOne({ where: { id }, relations: { company: true } });
    if (!link) throw new ResourceNotFoundException('Link de cadastro');
    return this.signupView(link);
  }

  async revokeSignupLink(id: string) {
    const repo = this.ds.getRepository(SignupLink);
    if (!(await repo.existsBy({ id }))) throw new ResourceNotFoundException('Link de cadastro');
    await repo
      .createQueryBuilder()
      .update()
      .set({ revokedAt: () => 'now()' })
      .where('id = :id AND revoked_at IS NULL', { id })
      .execute();
    await this.audit.record('signup_link.revoke', 'signup_link', id);
    return this.signupLink(id);
  }

  private invalidSignup() {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      CommonErrorCodes.SIGNUP_LINK_INVALID,
      'Link de cadastro inválido ou expirado. Peça um novo ao administrador.',
    );
  }

  /** Public: what the sign-up page shows (nothing beyond the company name and the deadline). */
  async describeSignupLink(token: string) {
    const link = await this.ds
      .getRepository(SignupLink)
      .createQueryBuilder('l')
      .leftJoinAndSelect('l.company', 'c')
      .where('l.token = :token', { token })
      .andWhere('l.revokedAt IS NULL AND l.expiresAt > now()')
      .andWhere('(l.maxUses IS NULL OR l.uses < l.maxUses)')
      .getOne();
    if (!link || (link.company && !link.company.active)) throw this.invalidSignup();
    return { companyName: link.company?.name ?? null, expiresAt: link.expiresAt };
  }

  /**
   * Public sign-up: the link is locked (concurrent sign-ups cannot exceed its limit), the executor
   * and the login are created with the password the person chose, and the admins are notified.
   * Returns the new user's id so the caller opens the session.
   */
  async signup(dto: SignupDto): Promise<string> {
    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const outbox: Outbox = [];
    try {
      const userId = await withTransaction(this.ds, async (manager) => {
        outbox.length = 0;
        const [link] = await manager.query<
          { id: string; company_id: string | null; uses: number; max_uses: number | null }[]
        >(
          `SELECT id, company_id, uses, max_uses FROM signup_links
            WHERE token = $1 AND revoked_at IS NULL AND expires_at > now()
            FOR UPDATE`,
          [dto.token],
        );
        if (!link || (link.max_uses !== null && link.uses >= link.max_uses))
          throw this.invalidSignup();
        if (link.company_id) {
          const company = await manager.getRepository(Company).findOneBy({ id: link.company_id });
          if (!company?.active) throw this.invalidSignup();
        }
        const partner = await manager.getRepository(Partner).save(
          manager.getRepository(Partner).create({
            name: dto.name,
            document: dto.document ?? null,
            companyId: link.company_id,
            contactPhone: dto.contactPhone ?? null,
            notes: null,
            active: true,
          }),
        );
        const users = manager.getRepository(User);
        const user = await users.save(
          users.create({
            name: dto.name,
            email: dto.email,
            role: UserRole.PARTNER,
            partnerId: partner.id,
            active: true,
            passwordHash,
            mustChangePassword: false,
          }),
        );
        await manager.getRepository(SignupLink).increment({ id: link.id }, 'uses', 1);
        await this.audit.record(
          'partner.signup',
          'partner',
          partner.id,
          { signupLinkId: link.id, companyId: link.company_id },
          manager,
          user.id,
        );
        await this.notifications.notifyAdmins(
          manager,
          {
            kind: 'SIGNUP',
            title: 'Novo executor cadastrado pelo link',
            body: `${dto.name} (${dto.email})`,
            link: '/admin/parceiros',
          },
          outbox,
        );
        return user.id;
      });
      await this.notifications.flush(outbox);
      return userId;
    } catch (error) {
      throw this.mapUnique(error);
    }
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
