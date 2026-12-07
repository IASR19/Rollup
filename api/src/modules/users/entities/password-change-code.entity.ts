import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { User } from './user.entity';

/**
 * Six-digit code e-mailed to confirm a person's own password change. Only an HMAC of the code is
 * kept. It expires, allows a few attempts and is used once; asking for a new one voids the old.
 */
@Entity('password_change_codes')
@Index('IDX_password_change_codes_user', ['userId', 'createdAt'])
@Check('CHK_password_change_codes_attempts', `attempts >= 0`)
export class PasswordChangeCode extends BaseEntity {
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ name: 'code_hash', type: 'varchar', length: 64 })
  codeHash: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;
}
