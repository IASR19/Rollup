import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';

/**
 * Optional registry of companies (CNPJ) that executors may belong to. A company groups people
 * for reference only: it grants no access — each executor sees just their own activities.
 */
@Entity('companies')
@Index('UQ_companies_document', ['document'], { unique: true, where: 'document IS NOT NULL' })
export class Company extends BaseEntity {
  @Column({ type: 'varchar', length: 160 })
  name: string;

  /** CNPJ, digits only. */
  @Column({ type: 'varchar', length: 14, nullable: true })
  document: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}
