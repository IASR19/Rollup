import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { ImmutableEntity } from '../../../common/entities/base.entity';
import { Activity } from '../../activities/entities/activity.entities';

export enum ReviewStage {
  /** Rollup's internal review of a partner delivery. */
  INTERNAL = 'INTERNAL',
  /** The client's answer to a document sent to it (registered by the admin). */
  CLIENT = 'CLIENT',
}

export enum ReviewOutcome {
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export interface ChecklistAnswer {
  itemId: string;
  /** Snapshot of the item text at review time (items can be edited later). */
  label: string;
  ok: boolean;
}

/** Decision on one revision of an activity (append-only). Attachments are files with review_id. */
@Entity('reviews')
@Index('IDX_reviews_activity', ['activityId', 'createdAt'])
@Index('IDX_reviews_project_stage', ['projectId', 'stage', 'createdAt'])
export class Review extends ImmutableEntity {
  @Column({ name: 'activity_id', type: 'uuid' })
  activityId: string;

  @ManyToOne(() => Activity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'activity_id' })
  activity?: Activity;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @Column({ name: 'site_id', type: 'uuid' })
  siteId: string;

  /** Partner responsible when the review happened (quality reports). */
  @Column({ name: 'partner_id', type: 'uuid', nullable: true })
  partnerId: string | null;

  @Column({ name: 'deliverable_type_id', type: 'uuid' })
  deliverableTypeId: string;

  @Column({ type: 'int' })
  revision: number;

  @Column({ type: 'enum', enum: ReviewStage, enumName: 'review_stage' })
  stage: ReviewStage;

  @Column({ type: 'enum', enum: ReviewOutcome, enumName: 'review_outcome' })
  outcome: ReviewOutcome;

  @Column({ name: 'rejection_category_id', type: 'uuid', nullable: true })
  rejectionCategoryId: string | null;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'jsonb', nullable: true })
  checklist: ChecklistAnswer[] | null;
}
