import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { DataSource, Repository } from 'typeorm';

import { CommonErrorCodes } from '../../../common/constants/error-codes';
import { AppException } from '../../../common/exceptions';
import { JwtSettings, jwtSettings } from '../../../config/jwt.config';
import { withTransaction } from '../../../shared/helpers/transaction';
import { AuditService } from '../../audit/audit.service';
import { MailService } from '../../mail/mail.service';
import { hashToken } from '../../users/access-links.service';
import { PasswordChangeCode } from '../../users/entities/password-change-code.entity';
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

/** E-mailed code for one's own password change. */
export const PASSWORD_CODE_MINUTES = 15;
export const PASSWORD_CODE_ATTEMPTS = 5;
const PASSWORD_CODE_COOLDOWN_SECONDS = 60;

export interface IssuedSession extends SessionResponseDto {
  refreshToken: string;
  remember: boolean;
}

@Injectable()
export class AuthService {
  private readonly settings: JwtSettings;
  private readonly logger = new Logger(AuthService.name);
  private readonly production: boolean;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly ds: DataSource,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    this.settings = jwtSettings(config);
    this.production = config.get<string>('NODE_ENV') === 'production';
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
    // Outside the first access, changing one's own password needs the e-mailed code.
    if (!user.mustChangePassword)
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        CommonErrorCodes.PASSWORD_CODE_REQUIRED,
        'Para trocar a senha, confirme com o código enviado ao seu e-mail.',
      );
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
    const remember = await this.remembers(refreshToken, userId);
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

  /** Keeps the "remember me" choice of the current device when its session is renewed. */
  private async remembers(refreshToken: string | undefined, userId: string): Promise<boolean> {
    if (!refreshToken) return false;
    try {
      const payload = await this.jwt.verifyAsync<RefreshTokenPayload>(refreshToken, {
        secret: this.settings.refreshSecret,
        algorithms: ['HS256'],
      });
      return payload.sub === userId && payload.rem === true;
    } catch {
      return false; // Unreadable cookie: the new session simply does not "remember".
    }
  }

  private codeHash(userId: string, code: string) {
    return createHmac('sha256', this.settings.accessSecret)
      .update(`${userId}:${code}`)
      .digest('hex');
  }

  /**
   * Step 1 of one's own password change: e-mails a six-digit code (Resend). A new request voids
   * the previous code and is allowed once a minute.
   */
  async requestPasswordCode(userId: string) {
    const user = await this.users.findOneBy({ id: userId });
    if (!user || !user.active) throw this.inactive();
    if (!this.mail.enabled && this.production)
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        CommonErrorCodes.MAIL_UNAVAILABLE,
        'O envio de e-mail está indisponível. Peça ao administrador para definir a sua senha.',
      );
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const { id, expiresAt } = await withTransaction(this.ds, async (manager) => {
      // Serializes requests of the same person (cooldown and "one valid code" stay exact).
      await manager.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [userId]);
      const [recent] = await manager.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM password_change_codes
          WHERE user_id = $1 AND created_at > now() - make_interval(secs => $2)`,
        [userId, PASSWORD_CODE_COOLDOWN_SECONDS],
      );
      if (recent.n > 0)
        throw new AppException(
          HttpStatus.TOO_MANY_REQUESTS,
          CommonErrorCodes.PASSWORD_CODE_TOO_SOON,
          'Aguarde um minuto para pedir outro código.',
        );
      await manager.query(
        `UPDATE password_change_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL`,
        [userId],
      );
      const repo = manager.getRepository(PasswordChangeCode);
      const saved = await repo.save(
        repo.create({
          userId,
          codeHash: this.codeHash(userId, code),
          expiresAt: new Date(Date.now() + PASSWORD_CODE_MINUTES * 60_000),
          attempts: 0,
          usedAt: null,
        }),
      );
      return { id: saved.id, expiresAt: saved.expiresAt };
    });
    if (this.mail.enabled) {
      const sent = await this.mail.send({
        to: user.email,
        subject: 'Código para trocar a sua senha da Rollup',
        text: [
          `Olá, ${user.name}.`,
          '',
          'Use este código para confirmar a troca da sua senha na Rollup:',
          '',
          code,
          '',
          `Ele vale por ${PASSWORD_CODE_MINUTES} minutos e só pode ser usado uma vez.`,
          'Se não foi você que pediu, ignore este e-mail e avise o administrador.',
        ].join('\n'),
      });
      if (!sent) {
        await this.ds.getRepository(PasswordChangeCode).update(id, { usedAt: new Date() });
        throw new AppException(
          HttpStatus.SERVICE_UNAVAILABLE,
          CommonErrorCodes.MAIL_UNAVAILABLE,
          'Não conseguimos enviar o e-mail agora. Tente de novo em alguns minutos.',
        );
      }
    } else {
      // Development without e-mail: the code goes to the server log (never in production).
      this.logger.warn(`[dev] password change code for ${user.email}: ${code}`);
    }
    await this.audit.record(
      'auth.password_code_sent',
      'user',
      userId,
      undefined,
      undefined,
      userId,
    );
    return { email: user.email, expiresAt };
  }

  /**
   * Step 2: the e-mailed code confirms the new password. Wrong codes count; after a few the code
   * is void. Other sessions end and this device gets a fresh session.
   */
  async confirmPasswordChange(
    userId: string,
    code: string,
    newPassword: string,
    refreshToken: string | undefined,
  ): Promise<IssuedSession> {
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    const outcome = await withTransaction(this.ds, async (manager) => {
      const [row] = await manager.query<{ id: string; code_hash: string; attempts: number }[]>(
        `SELECT id, code_hash, attempts FROM password_change_codes
          WHERE user_id = $1 AND used_at IS NULL AND expires_at > now()
          ORDER BY created_at DESC LIMIT 1
          FOR UPDATE`,
        [userId],
      );
      if (!row) return 'invalid' as const;
      const expected = Buffer.from(row.code_hash, 'hex');
      const given = Buffer.from(this.codeHash(userId, code), 'hex');
      if (!timingSafeEqual(expected, given)) {
        // Counted (and committed) before answering; the last allowed attempt voids the code.
        await manager.query(
          `UPDATE password_change_codes
              SET attempts = attempts + 1,
                  used_at = CASE WHEN attempts + 1 >= $2 THEN now() ELSE used_at END
            WHERE id = $1`,
          [row.id, PASSWORD_CODE_ATTEMPTS],
        );
        return 'invalid' as const;
      }
      await manager.query(`UPDATE password_change_codes SET used_at = now() WHERE id = $1`, [
        row.id,
      ]);
      const repo = manager.getRepository(User);
      await repo.update(userId, {
        passwordHash,
        failedLoginCount: 0,
        lockedUntil: null,
        mustChangePassword: false,
      });
      await repo.increment({ id: userId }, 'tokenVersion', 1);
      await this.audit.record(
        'auth.password_changed',
        'user',
        userId,
        { via: 'email_code' },
        manager,
        userId,
      );
      return 'changed' as const;
    });
    if (outcome === 'invalid')
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        CommonErrorCodes.PASSWORD_CODE_INVALID,
        'Código inválido ou expirado. Confira o e-mail ou peça um novo código.',
      );
    const remember = await this.remembers(refreshToken, userId);
    const fresh = await this.users.findOne({ where: { id: userId }, relations: { partner: true } });
    if (!fresh || !fresh.active) throw this.inactive();
    return this.issue(fresh, remember);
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
      superAdmin: user.superAdmin,
      mustChangePassword: user.mustChangePassword,
      tutorialSeen: user.tutorialSeenAt !== null,
    };
  }

  /** The guided tour opened once (started or skipped): it no longer opens by itself. */
  async markTutorialSeen(userId: string) {
    await this.users.query(
      `UPDATE users SET tutorial_seen_at = COALESCE(tutorial_seen_at, now()) WHERE id = $1`,
      [userId],
    );
    return { tutorialSeen: true };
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
