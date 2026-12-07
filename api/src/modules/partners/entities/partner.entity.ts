import { Column, Entity, Index } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';

export enum PartnerKind {
  /** Outsourced company with one or more people. */
  COMPANY = 'COMPANY',
  /** Independent professional (PJ): a company with a single person. */
  INDIVIDUAL = 'INDIVIDUAL',
}

/**
 * Partner company. Activities are assigned to the company and every user of the company sees
 * them (decision 2026-12-07). Partners never see other partners.
 */
@Entity('partners')
@Index('UQ_partners_document', ['document'], { unique: true, where: 'document IS NOT NULL' })
@Index('IDX_partners_active', ['active'])
export class Partner extends BaseEntity {
  @Column({ type: 'varchar', length: 160 })
  name: string;

  @Column({ type: 'enum', enum: PartnerKind, enumName: 'partner_kind' })
  kind: PartnerKind;

  /** CNPJ or CPF, digits only. */
  @Column({ type: 'varchar', length: 14, nullable: true })
  document: string | null;

  @Column({ name: 'contact_email', type: 'varchar', length: 180, nullable: true })
  contactEmail: string | null;

  @Column({ name: 'contact_phone', type: 'varchar', length: 30, nullable: true })
  contactPhone: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}
