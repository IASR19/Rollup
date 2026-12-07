import { Column, Entity, Index } from 'typeorm';

import { ImmutableEntity } from '../../../common/entities/base.entity';

@Entity('audit_logs')
@Index('IDX_audit_logs_entity', ['entityType', 'entityId'])
@Index('IDX_audit_logs_created', ['createdAt'])
export class AuditLog extends ImmutableEntity {
  @Column({ type: 'varchar', length: 60 })
  action: string;

  @Column({ name: 'entity_type', type: 'varchar', length: 40 })
  entityType: string;

  @Column({ name: 'entity_id', type: 'varchar', length: 64, nullable: true })
  entityId: string | null;

  /** Small, non-sensitive context (never passwords, tokens or file contents). */
  @Column({ type: 'jsonb', nullable: true })
  data: Record<string, unknown> | null;
}
