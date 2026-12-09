import { Check, Column, Entity } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';

/** Credit bought from the AI provider (soft-deleted with a reason when entered by mistake). */
@Entity('ai_credit_topups')
@Check('CHK_ai_credit_topups_amount', 'amount_micro_usd > 0')
export class AiCreditTopup extends BaseEntity {
  @Column({ name: 'topup_date', type: 'date' })
  topupDate: string;

  /** bigint comes back as string. */
  @Column({ name: 'amount_micro_usd', type: 'bigint' })
  amountMicroUsd: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note: string | null;

  @Column({ name: 'deleted_reason', type: 'text', nullable: true })
  deletedReason: string | null;
}
