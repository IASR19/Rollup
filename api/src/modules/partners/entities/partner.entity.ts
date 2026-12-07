import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Company } from './company.entity';

/**
 * Executor: the person (usually a PJ contract) activities are assigned to. Each executor has
 * exactly one login and sees only their own activities; the company link is optional and only
 * informative (decision I41). The table keeps the original "partners" name: it is the PARTNER role.
 */
@Entity('partners')
@Index('UQ_partners_document', ['document'], {
  unique: true,
  where: 'document IS NOT NULL AND deleted_at IS NULL',
})
@Index('IDX_partners_active', ['active'])
@Index('IDX_partners_company', ['companyId'])
export class Partner extends BaseEntity {
  @Column({ type: 'varchar', length: 160 })
  name: string;

  /** CNPJ (or CPF) the executor is contracted under, digits only. */
  @Column({ type: 'varchar', length: 14, nullable: true })
  document: string | null;

  @Column({ name: 'company_id', type: 'uuid', nullable: true })
  companyId: string | null;

  @ManyToOne(() => Company, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'company_id' })
  company?: Company | null;

  @Column({ name: 'contact_phone', type: 'varchar', length: 30, nullable: true })
  contactPhone: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}
