import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { UserRole } from '../../../common/types/cls-user';
import { Partner } from '../../partners/entities/partner.entity';

@Entity('users')
@Check('CHK_users_partner_role', `(role = 'PARTNER') = (partner_id IS NOT NULL)`)
@Check('CHK_users_failed_logins', `failed_login_count >= 0`)
// One login per executor. Deleted users (logical delete) free their e-mail and executor.
@Index('UQ_users_partner', ['partnerId'], { unique: true, where: 'deleted_at IS NULL' })
@Index('UQ_users_email', ['email'], { unique: true, where: 'deleted_at IS NULL' })
export class User extends BaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 180 })
  email: string;

  /** Null while the invitation has not been accepted (the user cannot log in yet). */
  @Column({ name: 'password_hash', type: 'varchar', length: 100, nullable: true, select: false })
  passwordHash: string | null;

  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role' })
  role: UserRole;

  /** Required for PARTNER, forbidden for the other roles (CHECK constraint). */
  @Column({ name: 'partner_id', type: 'uuid', nullable: true })
  partnerId: string | null;

  @ManyToOne(() => Partner, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'partner_id' })
  partner?: Partner | null;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  /** Incremented on deactivation / password change / role change / logout to revoke tokens. */
  @Column({ name: 'token_version', type: 'int', default: 0 })
  tokenVersion: number;

  @Column({ name: 'failed_login_count', type: 'int', default: 0 })
  failedLoginCount: number;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  /**
   * Set when the password was chosen by the admin (temporary password on creation or a reset):
   * the person must define their own password before using anything else (checked on the server).
   */
  @Column({ name: 'must_change_password', type: 'boolean', default: false })
  mustChangePassword: boolean;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  /** When the person first saw (or skipped) the guided tour; null = it opens by itself. */
  @Column({ name: 'tutorial_seen_at', type: 'timestamptz', nullable: true })
  tutorialSeenAt: Date | null;
}
