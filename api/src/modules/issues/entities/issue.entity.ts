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

  @Column({ name: 'due_date', type: 'date', nullable: true })
  dueDate: string | null;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ name: 'resolved_by', type: 'uuid', nullable: true })
  resolvedBy: string | null;

  @Column({ type: 'text', nullable: true })
  resolution: string | null;
}
