import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity, ImmutableEntity } from '../../../common/entities/base.entity';
import { BoardColumn } from '../../board/entities/board.entities';
import { DeliverableType } from '../../catalog/entities/catalog.entities';
import { Partner } from '../../partners/entities/partner.entity';
import { ActivityState, ReworkSource } from '../../pipeline/pipeline.rules';
import { Project, ProjectDeliverable } from '../../projects/entities/project.entities';
import { Site } from '../../sites/entities/site.entity';

/**
 * Production of one deliverable (step) of one site by one executor — the Kanban card.
 * Dates are local calendar dates (YYYY-MM-DD); instants are timestamptz (UTC).
 */
@Entity('activities')
@Index('UQ_activities_site_deliverable', ['siteId', 'projectDeliverableId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('IDX_activities_project_state', ['projectId', 'state'])
@Index('IDX_activities_partner_state', ['partnerId', 'state'])
@Index('IDX_activities_project_type', ['projectId', 'deliverableTypeId'])
@Index('IDX_activities_site', ['siteId'])
@Index('IDX_activities_board_column', ['boardColumnId'])
@Check('CHK_activities_revision', 'revision >= 0')
export class Activity extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ name: 'site_id', type: 'uuid' })
  siteId: string;

  @ManyToOne(() => Site, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'site_id' })
  site?: Site;

  @Column({ name: 'project_deliverable_id', type: 'uuid' })
  projectDeliverableId: string;

  @ManyToOne(() => ProjectDeliverable, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_deliverable_id' })
  projectDeliverable?: ProjectDeliverable;

  /** Denormalized from the project deliverable for filtering. */
  @Column({ name: 'deliverable_type_id', type: 'uuid' })
  deliverableTypeId: string;

  @ManyToOne(() => DeliverableType, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'deliverable_type_id' })
  deliverableType?: DeliverableType;

  @Column({ name: 'partner_id', type: 'uuid', nullable: true })
  partnerId: string | null;

  @ManyToOne(() => Partner, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'partner_id' })
  partner?: Partner | null;

  @Column({
    type: 'enum',
    enum: ActivityState,
    enumName: 'activity_state',
    default: ActivityState.BLOCKED,
  })
  state: ActivityState;

  /** Current revision (0 = REV00). */
  @Column({ type: 'int', default: 0 })
  revision: number;

  /** Set when returned for correction (internal rejection / client return); cleared on delivery. */
  @Column({
    name: 'rework_source',
    type: 'enum',
    enum: ReworkSource,
    enumName: 'activity_rework_source',
    nullable: true,
  })
  reworkSource: ReworkSource | null;

  @Column({ name: 'planned_date', type: 'date', nullable: true })
  plannedDate: string | null;

  @Column({ name: 'replanned_date', type: 'date', nullable: true })
  replannedDate: string | null;

  /** Real completion date (internal approval); filled automatically, editable by the admin. */
  @Column({ name: 'actual_date', type: 'date', nullable: true })
  actualDate: string | null;

  /** SLA deadline: available date + SLA business days (holidays skipped). Fixed when the clock starts. */
  @Column({ name: 'sla_due_date', type: 'date', nullable: true })
  slaDueDate: string | null;

  /** Partner's own forecast of delivery. */
  @Column({ name: 'forecast_date', type: 'date', nullable: true })
  forecastDate: string | null;

  /**
   * Delivery released: the executor may deliver (previous step approved — AUTO — or released by an
   * admin — MANUAL). An AUTO release of a step not started is undone if the previous step goes
   * back. Work may start before it (parallel work).
   */
  @Column({ name: 'delivery_released_at', type: 'timestamptz', nullable: true })
  deliveryReleasedAt: Date | null;

  @Column({ name: 'delivery_release_source', type: 'varchar', length: 10, nullable: true })
  deliveryReleaseSource: 'AUTO' | 'MANUAL' | null;

  /** SLA clock start: delivery released and input package ready. */
  @Column({ name: 'available_at', type: 'timestamptz', nullable: true })
  availableAt: Date | null;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  /** First delivery (REV00) — SLA clock end. */
  @Column({ name: 'first_delivered_at', type: 'timestamptz', nullable: true })
  firstDeliveredAt: Date | null;

  @Column({ name: 'last_delivered_at', type: 'timestamptz', nullable: true })
  lastDeliveredAt: Date | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @Column({ name: 'client_approved_at', type: 'timestamptz', nullable: true })
  clientApprovedAt: Date | null;

  /**
   * Created column of the board it is shown in (null = the column of its state). Counts only while
   * `state` is the column's base state; cleared when the state changes, kept through a pendency.
   */
  @Column({ name: 'board_column_id', type: 'uuid', nullable: true })
  boardColumnId: string | null;

  @ManyToOne(() => BoardColumn, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'board_column_id' })
  boardColumn?: BoardColumn | null;
}

export enum ActivityEventKind {
  STATE = 'STATE',
  ASSIGN = 'ASSIGN',
  DATES = 'DATES',
  FORECAST = 'FORECAST',
  /** Delivery released (AUTO or MANUAL). */
  RELEASE = 'RELEASE',
  /** Step marked as already completed / not applicable / back in the flow. */
  FLOW = 'FLOW',
  /** Moved in or out of a created column of the board (the state stays). */
  COLUMN = 'COLUMN',
}

/**
 * One message of the discussion about a task (executor and admins). Append-only: it is kept as
 * history. Shown on the task and on the later steps of the site.
 */
@Entity('activity_comments')
@Index('IDX_activity_comments_activity', ['activityId', 'createdAt'])
export class ActivityComment extends ImmutableEntity {
  @Column({ name: 'activity_id', type: 'uuid' })
  activityId: string;

  @ManyToOne(() => Activity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'activity_id' })
  activity?: Activity;

  /** Revision the task was on when it was written. */
  @Column({ type: 'int' })
  revision: number;

  @Column({ type: 'text' })
  body: string;
}

/** Append-only history of an activity (who, when, what, why). */
@Entity('activity_events')
@Index('IDX_activity_events_activity', ['activityId', 'createdAt'])
@Index('IDX_activity_events_project_to', ['projectId', 'toState', 'createdAt'])
@Index('IDX_activity_events_site', ['siteId', 'createdAt'])
export class ActivityEvent extends ImmutableEntity {
  @Column({ name: 'activity_id', type: 'uuid' })
  activityId: string;

  @ManyToOne(() => Activity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'activity_id' })
  activity?: Activity;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @Column({ name: 'site_id', type: 'uuid' })
  siteId: string;

  /** Partner assigned when the event happened (performance reports). */
  @Column({ name: 'partner_id', type: 'uuid', nullable: true })
  partnerId: string | null;

  @Column({ type: 'enum', enum: ActivityEventKind, enumName: 'activity_event_kind' })
  kind: ActivityEventKind;

  @Column({
    name: 'from_state',
    type: 'enum',
    enum: ActivityState,
    enumName: 'activity_event_from_state',
    nullable: true,
  })
  fromState: ActivityState | null;

  @Column({
    name: 'to_state',
    type: 'enum',
    enum: ActivityState,
    enumName: 'activity_event_to_state',
    nullable: true,
  })
  toState: ActivityState | null;

  @Column({ type: 'int' })
  revision: number;

  @Column({ type: 'varchar', length: 30, nullable: true })
  action: string | null;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ name: 'rejection_category_id', type: 'uuid', nullable: true })
  rejectionCategoryId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  data: Record<string, unknown> | null;
}
