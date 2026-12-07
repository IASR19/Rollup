import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Company } from './company.entity';

/**
 * Shared sign-up link for executors: many people use the same link, each one creating their own
 * executor and login. It expires, can be revoked and may have a limit of uses; when it has a
 * company, everyone who signs up through it is linked to that company. The token is kept as is so
 * the admin can copy the link again (it only allows creating an executor account).
 */
@Entity('signup_links')
@Check('CHK_signup_links_uses', `uses >= 0 AND (max_uses IS NULL OR max_uses > 0)`)
export class SignupLink extends BaseEntity {
  @Index('UQ_signup_links_token', { unique: true })
  @Column({ type: 'varchar', length: 64 })
  token: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  label: string | null;

  @Column({ name: 'company_id', type: 'uuid', nullable: true })
  companyId: string | null;

  @ManyToOne(() => Company, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'company_id' })
  company?: Company | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'max_uses', type: 'int', nullable: true })
  maxUses: number | null;

  @Column({ type: 'int', default: 0 })
  uses: number;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;
}
