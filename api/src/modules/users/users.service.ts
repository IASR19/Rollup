import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
  UnauthorizedOperationException,
} from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { isUniqueViolation, withTransaction } from '../../shared/helpers/transaction';
import { ActivityPlanningService } from '../activities/activity-planning.service';
import { AuditService } from '../audit/audit.service';
import { Partner } from '../partners/entities/partner.entity';
import { AccessLinksService } from './access-links.service';
import { CreateUserDto, UpdateUserDto } from './dto/user.dto';
import { User } from './entities/user.entity';
import { UserTokenPurpose } from './entities/user-token.entity';

export const BCRYPT_ROUNDS = 12;

export type UserStatus = 'PENDING' | 'ACTIVE' | 'LOCKED' | 'INACTIVE' | 'TEMPORARY';

interface UserRow {
  user: User;
  hasPassword: boolean;
  locked: boolean;
}

function view({ user, hasPassword, locked }: UserRow) {
  const status: UserStatus = !user.active
    ? 'INACTIVE'
    : !hasPassword
      ? 'PENDING'
      : locked
        ? 'LOCKED'
        : user.mustChangePassword
          ? 'TEMPORARY'
          : 'ACTIVE';
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    superAdmin: user.superAdmin,
    /** Only an ADMIN receives these. */
    notifications:
      user.role === UserRole.ADMIN
        ? {
            deliveries: user.notifyDeliveries,
            dailyReport: user.notifyDailyReport,
            weeklyReport: user.notifyWeeklyReport,
          }
        : null,
    partner: user.partner ? { id: user.partner.id, name: user.partner.name } : null,
    active: user.active,
    status,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly links: AccessLinksService,
    private readonly audit: AuditService,
    private readonly planning: ActivityPlanningService,
  ) {}

  private query() {
    return this.users
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.partner', 'p')
      .addSelect('(u.password_hash IS NOT NULL)', 'has_password')
      .addSelect('(u.locked_until IS NOT NULL AND u.locked_until > now())', 'is_locked');
  }

  private async rows(qb: ReturnType<UsersService['query']>): Promise<UserRow[]> {
    const { entities, raw } = await qb.getRawAndEntities();
    const flags = new Map<string, { has_password: boolean; is_locked: boolean }>(
      raw.map((r: any) => [r.u_id, r]),
    );
    return entities.map((user) => ({
      user,
      hasPassword: Boolean(flags.get(user.id)?.has_password),
      locked: Boolean(flags.get(user.id)?.is_locked),
    }));
  }

  async list() {
    const rows = await this.rows(
      this.query().orderBy('u.active', 'DESC').addOrderBy('u.name', 'ASC'),
    );
    const active = rows.filter((r) => r.user.active);
    return {
      items: rows.map(view),
      summary: {
        admins: active.filter((r) => r.user.role === UserRole.ADMIN).length,
        partners: active.filter((r) => r.user.role === UserRole.PARTNER).length,
        pmo: active.filter((r) => r.user.role === UserRole.PMO).length,
        pending: active.filter((r) => !r.hasPassword).length,
      },
    };
  }

  async get(id: string) {
    const [row] = await this.rows(this.query().where('u.id = :id', { id }));
    if (!row) throw new ResourceNotFoundException('Usuário');
    return view(row);
  }

  /**
   * Validates the role ⇄ executor pairing: the executor exists, is active and has no other login
   * (each executor is one person and sees only their own activities).
   */
  private async resolvePartner(
    role: UserRole,
    partnerId: string | null | undefined,
    selfId?: string,
  ) {
    if (role !== UserRole.PARTNER) {
      if (partnerId)
        throw new BusinessException(
          CommonErrorCodes.USER_PARTNER_NOT_ALLOWED,
          'Somente usuários do perfil Executor são vinculados a um executor.',
        );
      return null;
    }
    if (!partnerId)
      throw new BusinessException(
        CommonErrorCodes.USER_PARTNER_REQUIRED,
        'Escolha o executor deste usuário.',
      );
    const partner = await this.ds.getRepository(Partner).findOneBy({ id: partnerId });
    if (!partner || !partner.active)
      throw new BusinessException(
        CommonErrorCodes.USER_PARTNER_REQUIRED,
        'Executor não encontrado ou inativo.',
      );
    const other = await this.users.findOneBy({ partnerId });
    if (other && other.id !== selfId)
      throw new ConflictException(
        CommonErrorCodes.USER_PARTNER_TAKEN,
        'Este executor já tem um login. Cada executor entra com um único e-mail.',
      );
    return partner.id;
  }

  /**
   * Only a superadmin makes (or unmakes) another superadmin, and only an ADMIN can be one.
   * `actor` is absent for the internal callers (executor signup, seeds): they never ask for it.
   */
  private assertSuperAdminChange(requested: boolean | undefined, role: UserRole, actor?: ClsUser) {
    if (requested === undefined) return;
    if (!actor?.superAdmin)
      throw new UnauthorizedOperationException('Só um superadmin define quem é superadmin.');
    if (requested && role !== UserRole.ADMIN)
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'Só um administrador pode ser superadmin.',
      );
  }

  async create(dto: CreateUserDto, actor?: ClsUser) {
    this.assertSuperAdminChange(dto.superAdmin, dto.role, actor);
    const partnerId = await this.resolvePartner(dto.role, dto.partnerId);
    try {
      const { user, link } = await withTransaction(this.ds, async (manager) => {
        const repo = manager.getRepository(User);
        const created = await repo.save(
          repo.create({
            name: dto.name,
            email: dto.email,
            role: dto.role,
            superAdmin: dto.superAdmin ?? false,
            partnerId,
            active: true,
            passwordHash: null,
          }),
        );
        const issued = await this.links.issue(manager, created, UserTokenPurpose.INVITE);
        await this.audit.record(
          'user.create',
          'user',
          created.id,
          { role: created.role, partnerId, superAdmin: created.superAdmin },
          manager,
        );
        return { user: created, link: issued };
      });
      const delivery = await this.links.deliver(user, link);
      return { user: await this.get(user.id), accessLink: delivery };
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException(
          CommonErrorCodes.USER_EMAIL_TAKEN,
          'Já existe um usuário com este e-mail.',
        );
      throw error;
    }
  }

  /**
   * A superadmin's account is managed by superadmins only: another admin cannot edit, deactivate,
   * delete it, set its password nor issue its access link (that would hand over the AI and the
   * creation of projects).
   */
  private assertMayManage(target: User, actor: ClsUser) {
    if (target.superAdmin && !actor.superAdmin)
      throw new UnauthorizedOperationException('Só um superadmin altera a conta de um superadmin.');
  }

  /**
   * Called before `targetId` stops being an active superadmin (demoted, role changed, deactivated
   * or deleted). Locks every superadmin row in the same order, so two superadmins removing each
   * other at the same time run one after the other, and the second one finds no one left.
   */
  private async assertSuperAdminLeft(manager: EntityManager, targetId: string) {
    const supers: { id: string; active: boolean }[] = await manager.query(
      `SELECT id, active FROM users WHERE is_super_admin AND deleted_at IS NULL ORDER BY id FOR UPDATE`,
    );
    if (!supers.some((u) => u.id !== targetId && u.active))
      throw new BusinessException(
        CommonErrorCodes.USER_LAST_SUPER_ADMIN,
        'É preciso manter pelo menos um superadmin ativo.',
      );
  }

  async update(id: string, dto: UpdateUserDto, actor: ClsUser) {
    const user = await this.users.findOneBy({ id });
    if (!user) throw new ResourceNotFoundException('Usuário');
    this.assertMayManage(user, actor);

    if (
      id === actor.id &&
      ((dto.role && dto.role !== user.role) ||
        dto.active === false ||
        (dto.superAdmin !== undefined && dto.superAdmin !== user.superAdmin))
    ) {
      throw new BusinessException(
        CommonErrorCodes.USER_CANNOT_CHANGE_SELF,
        'Você não pode alterar o próprio perfil nem inativar a própria conta.',
      );
    }

    const role = dto.role ?? user.role;
    this.assertSuperAdminChange(dto.superAdmin, role, actor);
    // Leaving the ADMIN role also ends the superadmin (only an ADMIN can be one).
    const superAdmin = role === UserRole.ADMIN ? (dto.superAdmin ?? user.superAdmin) : false;
    const requestedPartner =
      role === UserRole.PARTNER
        ? dto.partnerId !== undefined
          ? dto.partnerId
          : user.partnerId
        : (dto.partnerId ?? null);
    // Only a change of role or executor is validated: editing (or deactivating) the login of an
    // executor that has since been deactivated must keep working.
    const unchanged = role === user.role && requestedPartner === user.partnerId;
    const partnerId = unchanged
      ? user.partnerId
      : await this.resolvePartner(role, requestedPartner, id);

    const patch: Partial<User> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (role !== user.role) patch.role = role;
    if (superAdmin !== user.superAdmin) patch.superAdmin = superAdmin;
    if (partnerId !== user.partnerId) patch.partnerId = partnerId;
    if (dto.active !== undefined && dto.active !== user.active) patch.active = dto.active;
    for (const key of ['notifyDeliveries', 'notifyDailyReport', 'notifyWeeklyReport'] as const) {
      if (dto[key] === undefined) continue;
      if (role !== UserRole.ADMIN)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'Só administradores recebem estas notificações.',
        );
      patch[key] = dto[key];
    }
    // Role, superadmin, executor or status changes revoke every session immediately.
    const revoke =
      'role' in patch || 'superAdmin' in patch || 'partnerId' in patch || 'active' in patch;

    await withTransaction(this.ds, async (manager) => {
      const repo = manager.getRepository(User);
      if (user.superAdmin && (patch.superAdmin === false || patch.active === false))
        await this.assertSuperAdminLeft(manager, id);
      if (Object.keys(patch).length > 0) await repo.update(id, patch);
      if (revoke) await repo.increment({ id }, 'tokenVersion', 1);
      await this.audit.record(
        'user.update',
        'user',
        id,
        {
          fields: Object.keys(patch),
          role: patch.role,
          active: patch.active,
          superAdmin: patch.superAdmin,
          notifyDeliveries: patch.notifyDeliveries,
          notifyDailyReport: patch.notifyDailyReport,
          notifyWeeklyReport: patch.notifyWeeklyReport,
        },
        manager,
      );
    });
    return this.get(id);
  }

  /**
   * Admin defines a new password for a user: every open session of that user ends, pending access
   * links stop working and a temporary lockout is cleared. The password itself is never logged.
   */
  async setPassword(id: string, password: string, actor: ClsUser) {
    // The admin may also set their own password; then it is not temporary (they chose it).
    const own = id === actor.id;
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await withTransaction(this.ds, async (manager) => {
      const repo = manager.getRepository(User);
      const target = await repo.findOneBy({ id });
      if (!target) throw new ResourceNotFoundException('Usuário');
      this.assertMayManage(target, actor);
      // Someone else's: the admin knows it, so the person defines their own at the next login.
      await repo.update(id, {
        passwordHash,
        failedLoginCount: 0,
        lockedUntil: null,
        mustChangePassword: !own,
      });
      await repo.increment({ id }, 'tokenVersion', 1);
      await manager.query(
        `UPDATE user_tokens SET revoked_at = now() WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
        [id],
      );
      await this.audit.record('user.password_set', 'user', id, { own }, manager);
    });
    return this.get(id);
  }

  /**
   * Logical delete (admin, never themselves): the user disappears from lists and cannot sign in,
   * but stays in the history (who did what). The e-mail becomes free for a new account. Deleting
   * an executor's login deletes the executor too: it leaves the assignment lists and keeps its name
   * on delivered work (history and payments), while its tasks not delivered yet become unassigned
   * ("sem executor"), each with an ASSIGN event, waiting for another executor.
   */
  async remove(id: string, actor: ClsUser) {
    if (id === actor.id)
      throw new BusinessException(
        CommonErrorCodes.USER_CANNOT_CHANGE_SELF,
        'Você não pode excluir o seu próprio usuário.',
      );
    await withTransaction(this.ds, async (manager) => {
      const repo = manager.getRepository(User);
      const user = await repo.findOneBy({ id });
      if (!user) throw new ResourceNotFoundException('Usuário');
      this.assertMayManage(user, actor);
      if (user.superAdmin) await this.assertSuperAdminLeft(manager, id);
      await repo.update(id, { active: false });
      await repo.increment({ id }, 'tokenVersion', 1);
      await repo.softDelete(id);
      await manager.query(
        `UPDATE user_tokens SET revoked_at = now() WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
        [id],
      );
      let unassigned = 0;
      if (user.partnerId) {
        const open: { id: string }[] = await manager.query(
          `SELECT id FROM activities WHERE partner_id = $1 AND deleted_at IS NULL`,
          [user.partnerId],
        );
        // Only tasks still in the executor's hands move (the planning service skips the others).
        unassigned = (
          await this.planning.assignPartner(
            manager,
            { activityIds: open.map((a) => a.id) },
            null,
            actor.id,
          )
        ).updated;
        await manager.getRepository(Partner).update(user.partnerId, { active: false });
        await manager.getRepository(Partner).softDelete(user.partnerId);
      }
      await this.audit.record(
        'user.delete',
        'user',
        id,
        { email: user.email, role: user.role, partnerId: user.partnerId, unassigned },
        manager,
      );
    });
  }

  /**
   * New single-use access link (first access or forgotten password). Previous unused links stop
   * working. Accepting the link also clears a temporary lockout.
   */
  async issueAccessLink(id: string, actor: ClsUser) {
    const user = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.id = :id', { id })
      .getOne();
    if (!user) throw new ResourceNotFoundException('Usuário');
    this.assertMayManage(user, actor);
    if (!user.active)
      throw new BusinessException(
        CommonErrorCodes.AUTH_USER_INACTIVE,
        'Reative o usuário antes de gerar um link de acesso.',
      );
    const purpose = user.passwordHash ? UserTokenPurpose.RESET : UserTokenPurpose.INVITE;
    const link = await withTransaction(this.ds, async (manager) => {
      const issued = await this.links.issue(manager, user, purpose);
      await this.audit.record('user.access_link', 'user', id, { purpose }, manager);
      return issued;
    });
    return this.links.deliver(user, link);
  }
}
