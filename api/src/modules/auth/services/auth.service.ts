import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { DataSource, Repository } from 'typeorm';

import { CommonErrorCodes } from '../../../common/constants/error-codes';
import { AppException } from '../../../common/exceptions';
import { JwtSettings, jwtSettings } from '../../../config/jwt.config';
import { withTransaction } from '../../../shared/helpers/transaction';
import { AuditService } from '../../audit/audit.service';
import { hashToken } from '../../users/access-links.service';
import { User } from '../../users/entities/user.entity';
import { UserToken } from '../../users/entities/user-token.entity';
import { BCRYPT_ROUNDS } from '../../users/users.service';
import { AccessTokenPayload, RefreshTokenPayload } from '../auth.constants';
import { SessionResponseDto } from '../dto/auth.dto';

// Used to keep timing similar when the e-mail does not exist or has no password yet.
const DUMMY_HASH = '$2b$12$Cf38TG6Lk7Kq2kUGtqpkmerDDHnjAkRh/1MQ/1pRRS.5qwogVe5tq';

/** Consecutive wrong passwords before a temporary lock. */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

export interface IssuedSession extends SessionResponseDto {
  refreshToken: string;
  remember: boolean;
}

@Injectable()
export class AuthService {
  private readonly settings: JwtSettings;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    this.settings = jwtSettings(config);
  }

  private invalidCredentials() {
    return new AppException(
      HttpStatus.UNAUTHORIZED,
      CommonErrorCodes.AUTH_INVALID_CREDENTIALS,
      'E-mail ou senha incorretos.',
    );
  }

  /**
   * 401 on the login; 403 for someone already signed in (a 401 would make the app renew the
   * session and retry for nothing).
   */
  private locked(status: HttpStatus = HttpStatus.UNAUTHORIZED) {
    return new AppException(
      status,
      CommonErrorCodes.AUTH_ACCOUNT_LOCKED,
      `Acesso bloqueado por ${LOCK_MINUTES} minutos após várias tentativas incorretas. Tente mais tarde ou peça um novo link de acesso ao administrador.`,
    );
  }

  private inactive() {
    return new AppException(
      HttpStatus.UNAUTHORIZED,
      CommonErrorCodes.AUTH_USER_INACTIVE,
      'Usuário inativo. Fale com o administrador.',
    );
  }

  async login(email: string, password: string, remember: boolean): Promise<IssuedSession> {
    const { entities, raw } = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .leftJoinAndSelect('u.partner', 'p')
      .addSelect('(u.locked_until IS NOT NULL AND u.locked_until > now())', 'is_locked')
      .where('u.email = :email', { email })
      .getRawAndEntities();
    const user = entities[0];
    const locked = Boolean(raw[0]?.is_locked);

    if (user && locked) throw this.locked();

    const valid = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !user.passwordHash || !valid) {
      if (user) await this.registerFailure(user.id);
      throw this.invalidCredentials();
    }
    if (!user.active || (user.partner && !user.partner.active)) throw this.inactive();

    await this.users.update(user.id, {
      lastLoginAt: new Date(),
      failedLoginCount: 0,
      lockedUntil: null,
    });
    await this.audit.record('auth.login', 'user', user.id, undefined, undefined, user.id);
    return this.issue(user, remember);
  }

  /** Atomic counter: concurrent wrong attempts cannot skip the lock. */
  private async registerFailure(userId: string) {
    await this.users.query(
      `UPDATE users
          SET failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END,
              locked_until = CASE WHEN failed_login_count + 1 >= $2
                                  THEN now() + make_interval(mins => $3) ELSE locked_until END
        WHERE id = $1`,
      [userId, MAX_FAILED_LOGINS, LOCK_MINUTES],
    );
    await this.audit.record('auth.login_failed', 'user', userId, undefined, undefined, userId);
  }

  async refresh(refreshToken: string | undefined): Promise<IssuedSession> {
    const invalid = () =>
      new AppException(
        HttpStatus.UNAUTHORIZED,
        CommonErrorCodes.AUTH_REFRESH_INVALID,
        'Sessão expirada. Entre novamente.',
      );
    if (!refreshToken) throw invalid();
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshTokenPayload>(refreshToken, {
        secret: this.settings.refreshSecret,
        algorithms: ['HS256'],
      });
    } catch {
      throw invalid();
    }
    if (payload.typ !== 'refresh') throw invalid();
    const user = await this.users.findOne({
      where: { id: payload.sub },
      relations: { partner: true },
    });
    if (!user || !user.active || user.tokenVersion !== payload.tv) throw invalid();
    if (user.partner && !user.partner.active) throw invalid();
    return this.issue(user, payload.rem);
  }

  /**
   * Logout: bumps the user's tokenVersion, invalidating every refresh/access token issued so far
   * (all of this user's sessions). An unknown or already-invalid token is ignored.
   */
  async revoke(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    let payload: RefreshTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<RefreshTokenPayload>(refreshToken, {
        secret: this.settings.refreshSecret,
        algorithms: ['HS256'],
      });
    } catch {
      return;
    }
    if (payload.typ !== 'refresh') return;
    await this.users.increment({ id: payload.sub, tokenVersion: payload.tv }, 'tokenVersion', 1);
    await this.audit.record('auth.logout', 'user', payload.sub, undefined, undefined, payload.sub);
  }

  async me(userId: string) {
    const user = await this.users.findOne({ where: { id: userId }, relations: { partner: true } });
    if (!user) throw this.inactive();
    return this.sessionUser(user);
  }

  private invalidLink() {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      CommonErrorCodes.AUTH_ACCESS_LINK_INVALID,
      'Este link de acesso é inválido, expirou ou já foi usado. Peça um novo ao administrador.',
    );
  }

  /** Public: tells the access page who the link belongs to (no sensitive data). */
  async describeAccessLink(token: string) {
    const row = await this.ds
      .getRepository(UserToken)
      .createQueryBuilder('t')
      .innerJoinAndSelect('t.user', 'u')
      .where('t.tokenHash = :hash', { hash: hashToken(token) })
      .andWhere('t.usedAt IS NULL AND t.revokedAt IS NULL AND t.expiresAt > now()')
      .getOne();
    if (!row || !row.user?.active) throw this.invalidLink();
    return { name: row.user.name, email: row.user.email, purpose: row.purpose };
  }

  /** Defines the password through a single-use link and opens a session. */
  async acceptAccessLink(token: string, password: string): Promise<IssuedSession> {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const userId = await withTransaction(this.ds, async (manager) => {
      // The conditional UPDATE "takes" the token: two concurrent uses cannot both succeed.
      const taken = await manager
        .createQueryBuilder()
        .update(UserToken)
        .set({ usedAt: () => 'now()' })
        .where('token_hash = :hash', { hash: hashToken(token) })
        .andWhere('used_at IS NULL AND revoked_at IS NULL AND expires_at > now()')
        .returning('user_id')
        .execute();
      const id = (taken.raw as { user_id: string }[])[0]?.user_id;
      if (!id) throw this.invalidLink();
      const user = await manager
        .getRepository(User)
        .findOne({ where: { id }, relations: { partner: true } });
      if (!user || !user.active) throw this.invalidLink();
      // Checked before consuming the link: a person of a deactivated company keeps the link
      // unused and no password is set (the transaction rolls back).
      if (user.partner && !user.partner.active) throw this.inactive();
      await manager.getRepository(User).update(id, {
        passwordHash,
        failedLoginCount: 0,
        lockedUntil: null,
        mustChangePassword: false,
      });
      await manager.getRepository(User).increment({ id }, 'tokenVersion', 1);
      await this.audit.record('auth.access_link_used', 'user', id, undefined, manager, id);
      return id;
    });
    const user = await this.users.findOne({ where: { id: userId }, relations: { partner: true } });
    if (!user || (user.partner && !user.partner.active)) throw this.inactive();
    await this.users.update(userId, { lastLoginAt: new Date() });
    return this.issue(user, false);
  }

  /**
   * Own password change: the current password is checked, every other session ends (tokenVersion)
   * and this device gets a fresh session, keeping its "remember me" choice.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    refreshToken: string | undefined,
  ): Promise<IssuedSession> {
    const { entities, raw } = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .leftJoinAndSelect('u.partner', 'p')
      .addSelect('(u.locked_until IS NOT NULL AND u.locked_until > now())', 'is_locked')
      .where('u.id = :id', { id: userId })
      .getRawAndEntities();
    const user = entities[0];
    if (!user || !user.active) throw this.inactive();
    // Wrong attempts count toward the same lockout as the login: a stolen session cannot guess
    // the current password to take the account over.
    if (raw[0]?.is_locked) throw this.locked(HttpStatus.FORBIDDEN);
    if (!user.passwordHash || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      await this.registerFailure(user.id);
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        CommonErrorCodes.PASSWORD_INCORRECT,
        'A senha atual não confere.',
      );
    }
    let remember = false;
    if (refreshToken)
      try {
        const payload = await this.jwt.verifyAsync<RefreshTokenPayload>(refreshToken, {
          secret: this.settings.refreshSecret,
          algorithms: ['HS256'],
        });
        remember = payload.sub === userId && payload.rem === true;
      } catch {
        // Unreadable cookie: the new session simply does not "remember".
      }
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await withTransaction(this.ds, async (manager) => {
      const repo = manager.getRepository(User);
      await repo.update(userId, {
        passwordHash,
        failedLoginCount: 0,
        lockedUntil: null,
        mustChangePassword: false,
      });
      await repo.increment({ id: userId }, 'tokenVersion', 1);
      await this.audit.record('auth.password_changed', 'user', userId, undefined, manager, userId);
    });
    const fresh = await this.users.findOne({ where: { id: userId }, relations: { partner: true } });
    return this.issue(fresh!, remember);
  }

  /** Opens a session for a user who has just been created with their own password (sign-up). */
  async openSession(userId: string): Promise<IssuedSession> {
    const user = await this.users.findOne({ where: { id: userId }, relations: { partner: true } });
    if (!user || !user.active) throw this.inactive();
    await this.users.update(userId, { lastLoginAt: new Date() });
    await this.audit.record('auth.login', 'user', userId, undefined, undefined, userId);
    return this.issue(user, false);
  }

  private sessionUser(user: User) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      partner: user.partner ? { id: user.partner.id, name: user.partner.name } : null,
      mustChangePassword: user.mustChangePassword,
    };
  }

  private async issue(user: User, remember: boolean): Promise<IssuedSession> {
    const access: AccessTokenPayload = {
      sub: user.id,
      role: user.role,
      tv: user.tokenVersion,
      typ: 'access',
    };
    const refresh: RefreshTokenPayload = {
      sub: user.id,
      tv: user.tokenVersion,
      rem: remember,
      typ: 'refresh',
    };
    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(access, {
        secret: this.settings.accessSecret,
        expiresIn: this.settings.accessExpiresIn as any,
      }),
      this.jwt.signAsync(refresh, {
        secret: this.settings.refreshSecret,
        expiresIn: this.settings.refreshExpiresIn as any,
      }),
    ]);
    return { accessToken, refreshToken, remember, user: this.sessionUser(user) };
  }
}
