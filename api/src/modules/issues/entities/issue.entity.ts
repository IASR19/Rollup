import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Activity } from '../../activities/entities/activity.entities';
import { Site } from '../../sites/entities/site.entity';

/** Who has to act to clear the issue. */
export enum IssueOwner {
  PARTNER = 'PARTNER',
  ROLLUP = 'ROLLUP',
  CLIENT = 'CLIENT',
}

export enum IssueStatus {
  OPEN = 'OPEN',
  RESOLVED = 'RESOLVED',
}

/** Pendência: something missing or wrong that blocks or delays a site (e.g. "falta foto da base"). */
@Entity('issues')
@Index('IDX_issues_project_status', ['projectId', 'status'])
@Index('IDX_issues_site', ['siteId'])
@Index('IDX_issues_activity', ['activityId'])
@Index('UQ_issues_activity_pausing', ['activityId'], {
  unique: true,
  where: `paused_state IS NOT NULL AND status = 'OPEN' AND deleted_at IS NULL`,
})
export class Issue extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @Column({ name: 'site_id', type: 'uuid' })
  siteId: string;

  @ManyToOne(() => Site, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'site_id' })
  site?: Site;

  /** Optional: the deliverable it concerns. Partners only see issues of their activities. */
  @Column({ name: 'activity_id', type: 'uuid', nullable: true })
  activityId: string | null;

  @ManyToOne(() => Activity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'activity_id' })
  activity?: Activity | null;

  @Column({ type: 'varchar', length: 160 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: IssueOwner, enumName: 'issue_owner' })
  owner: IssueOwner;

  @Column({ type: 'enum', enum: IssueStatus, enumName: 'issue_status', default: IssueStatus.OPEN })
  status: IssueStatus;

  /** When the problem was found (typed; the row's created_at is when it was registered). */
  @Column({ name: 'raised_on', type: 'date', nullable: true })
  raisedOn: string | null;

  /** Who it was reported to (free text, e.g. the client's contact). */
  @Column({ name: 'reported_to', type: 'varchar', length: 160, nullable: true })
  reportedTo: string | null;

  /**
   * The issue stopped the task (board column Pendência): the state the task was in, and goes back
   * to. null = an issue that does not stop the task.
   */
  @Column({ name: 'paused_state', type: 'varchar', length: 20, nullable: true })
  pausedState: string | null;

  @Column({ name: 'due_date', type: 'date', nullable: true })
  dueDate: string | null;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ name: 'resolved_by', type: 'uuid', nullable: true })
  resolvedBy: string | null;

  @Column({ type: 'text', nullable: true })
  resolution: string | null;

  /** Who solved it and when (typed; `resolved_by`/`resolved_at` say who registered it). */
  @Column({ name: 'solved_by', type: 'varchar', length: 160, nullable: true })
  solvedBy: string | null;

  @Column({ name: 'solved_on', type: 'date', nullable: true })
  solvedOn: string | null;
}
