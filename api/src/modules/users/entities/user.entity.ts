import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { UserRole } from '../../../common/types/cls-user';
import { Partner } from '../../partners/entities/partner.entity';
import { Project } from '../../projects/entities/project.entities';

@Entity('users')
@Check('CHK_users_partner_role', `(role = 'PARTNER') = (partner_id IS NOT NULL)`)
@Check('CHK_users_failed_logins', `failed_login_count >= 0`)
@Check('CHK_users_super_admin', `NOT is_super_admin OR role = 'ADMIN'`)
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

  /**
   * An ADMIN who also manages the AI (Gestão de IA, the AI settings of the catalog) and creates
   * projects. Only a superadmin makes another one (users API); the first comes from a migration
   * or the production bootstrap.
   */
  @Column({ name: 'is_super_admin', type: 'boolean', default: false })
  superAdmin: boolean;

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

  /**
   * What an ADMIN receives, in the bell and by e-mail (Usuários page): deliveries (and
   * recalls), the daily and the weekly activity report. No effect on the other roles.
   */
  @Column({ name: 'notify_deliveries', type: 'boolean', default: true })
  notifyDeliveries: boolean;

  @Column({ name: 'notify_daily_report', type: 'boolean', default: true })
  notifyDailyReport: boolean;

  @Column({ name: 'notify_weekly_report', type: 'boolean', default: true })
  notifyWeeklyReport: boolean;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  /** When the person first saw (or skipped) the guided tour; null = it opens by itself. */
  @Column({ name: 'tutorial_seen_at', type: 'timestamptz', nullable: true })
  tutorialSeenAt: Date | null;

  /** Rollup Bot: the project the chat opens on (the last one picked). */
  @Column({ name: 'chat_project_id', type: 'uuid', nullable: true })
  chatProjectId: string | null;

  @ManyToOne(() => Project, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'chat_project_id' })
  chatProject?: Project | null;
}
