import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

import { ImmutableEntity } from '../../../common/entities/base.entity';
import { Activity } from '../../activities/entities/activity.entities';
import { Project } from '../../projects/entities/project.entities';

/** A "Reporte diário" made to the client (decision I136). Undoing it deletes it. */
@Entity('client_reports')
@Index('IDX_client_reports_project', ['projectId', 'createdAt'])
export class ClientReport extends ImmutableEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  /** The draft as it was generated. Null only in the initial load: what was reported before I136. */
  @Column({ type: 'text', nullable: true })
  eml: string | null;
}

/** One send to the client covered by a report: sent again later, the task waits for a new one. */
@Entity('client_report_items')
@Index('IDX_client_report_items_report', ['reportId'])
@Index('UQ_client_report_items_send', ['activityId', 'sentAt'], { unique: true })
export class ClientReportItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'report_id', type: 'uuid' })
  reportId: string;

  @ManyToOne(() => ClientReport, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id' })
  report?: ClientReport;

  @Column({ name: 'activity_id', type: 'uuid' })
  activityId: string;

  @ManyToOne(() => Activity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'activity_id' })
  activity?: Activity;

  /** The task's `sent_at` when it was reported. */
  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt: Date | null;
}
