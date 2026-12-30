import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Activity } from '../../activities/entities/activity.entities';
import { StoredFile } from '../../files/entities/stored-file.entity';
import { Company } from '../../partners/entities/company.entity';
import { Partner } from '../../partners/entities/partner.entity';
import { AiReviewStatus } from '../../pipeline/pipeline.rules';
import { User } from '../../users/entities/user.entity';

export const AI_REVIEW_STATUSES: AiReviewStatus[] = [
  'QUEUED',
  'PROCESSING',
  'DONE',
  'FAILED',
  'WAIVED',
];

/**
 * AI pre-review of the first delivery of an activity. One row per activity (the review is
 * single-use); the row carries the queue state of the analysis service.
 */
@Entity('ai_reviews')
@Index('UQ_ai_reviews_activity', ['activityId'], { unique: true })
@Index('IDX_ai_reviews_partner', ['partnerId'])
@Index('IDX_ai_reviews_company', ['companyId'])
export class AiReview extends BaseEntity {
  @Column({ name: 'activity_id', type: 'uuid' })
  activityId: string;

  @ManyToOne(() => Activity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'activity_id' })
  activity?: Activity;

  /** Null only for a WAIVED row created by the admin without a file. */
  @Column({ name: 'file_id', type: 'uuid', nullable: true })
  fileId: string | null;

  @ManyToOne(() => StoredFile, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'file_id' })
  file?: StoredFile | null;

  @Column({ type: 'int' })
  revision: number;

  @Column({
    type: 'enum',
    enum: AI_REVIEW_STATUSES,
    enumName: 'ai_review_status',
  })
  status: AiReviewStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', nullable: true })
  nextAttemptAt: Date | null;

  @Column({ name: 'requested_by', type: 'uuid' })
  requestedBy: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'requested_by' })
  requester?: User;

  @Column({ name: 'requested_at', type: 'timestamptz' })
  requestedAt: Date;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  /** FILE_UNREADABLE | AI_ERROR | TIMEOUT | INTERNAL */
  @Column({ name: 'error_code', type: 'varchar', length: 40, nullable: true })
  errorCode: string | null;

  @Column({ name: 'scope_snapshot', type: 'text', nullable: true })
  scopeSnapshot: string | null;

  /** Premises (PREMISES files of the project) in force when the analysis ran. */
  @Column({ name: 'premises_file_ids', type: 'uuid', array: true, default: () => "'{}'" })
  premisesFileIds: string[];

  @Column({ type: 'text', nullable: true })
  summary: string | null;

  @Column({ name: 'scope_partial', type: 'boolean', default: false })
  scopePartial: boolean;

  @Column({ type: 'varchar', length: 60, nullable: true })
  model: string | null;

  @Column({ name: 'input_tokens', type: 'int', nullable: true })
  inputTokens: number | null;

  @Column({ name: 'output_tokens', type: 'int', nullable: true })
  outputTokens: number | null;

  @Column({ name: 'auto_delivered', type: 'boolean', default: false })
  autoDelivered: boolean;

  /** Note for the delivery, asked with the request (the delivery may be automatic); cleared by it. */
  @Column({ name: 'delivery_note', type: 'text', nullable: true })
  deliveryNote: string | null;

  @Column({ name: 'waived_by', type: 'uuid', nullable: true })
  waivedBy: string | null;

  @Column({ name: 'waived_reason', type: 'text', nullable: true })
  waivedReason: string | null;

  /** Executor of the activity when the review was requested (for the ranking). */
  @Column({ name: 'partner_id', type: 'uuid', nullable: true })
  partnerId: string | null;

  @ManyToOne(() => Partner, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'partner_id' })
  partner?: Partner | null;

  @Column({ name: 'company_id', type: 'uuid', nullable: true })
  companyId: string | null;

  @ManyToOne(() => Company, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'company_id' })
  company?: Company | null;
}
