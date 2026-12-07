import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Activity } from '../../activities/entities/activity.entities';
import { Partner } from '../../partners/entities/partner.entity';

/**
 * Monthly closing of one executor: the client-approved documents not paid before, frozen with the
 * price they had at closing. One per executor and month; cancelling is a logical delete that frees
 * the documents for a new closing.
 */
@Entity('payouts')
@Index('UQ_payouts_partner_month', ['partnerId', 'month'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('IDX_payouts_month', ['month'])
@Check('CHK_payouts_month', `month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)
@Check('CHK_payouts_total', 'total_cents >= 0 AND items_count > 0')
export class Payout extends BaseEntity {
  @Column({ name: 'partner_id', type: 'uuid' })
  partnerId: string;

  @ManyToOne(() => Partner, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'partner_id' })
  partner?: Partner;

  /** Closed month, YYYY-MM: documents approved by the client up to its last day. */
  @Column({ type: 'char', length: 7 })
  month: string;

  @Column({ name: 'paid_on', type: 'date' })
  paidOn: string;

  @Column({ name: 'total_cents', type: 'int' })
  totalCents: number;

  @Column({ name: 'items_count', type: 'int' })
  itemsCount: number;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null;

  @Column({ name: 'cancel_reason', type: 'varchar', length: 500, nullable: true })
  cancelReason: string | null;
}

/** One document of a closing, with the amount frozen at closing time. */
@Entity('payout_items')
@Index('UQ_payout_items_activity', ['activityId'], { unique: true, where: 'deleted_at IS NULL' })
@Index('IDX_payout_items_payout', ['payoutId'])
@Check('CHK_payout_items_amount', 'amount_cents > 0')
export class PayoutItem extends BaseEntity {
  @Column({ name: 'payout_id', type: 'uuid' })
  payoutId: string;

  @ManyToOne(() => Payout, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payout_id' })
  payout?: Payout;

  @Column({ name: 'activity_id', type: 'uuid' })
  activityId: string;

  @ManyToOne(() => Activity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'activity_id' })
  activity?: Activity;

  @Column({ name: 'amount_cents', type: 'int' })
  amountCents: number;
}
