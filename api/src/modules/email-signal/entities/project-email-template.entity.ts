import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Project } from '../../projects/entities/project.entities';

/**
 * A project's e-mail, edited by the superadmin: the executor's demand ("Sinalizar via e-mail",
 * decision I109) or the daily report to the client (decision I115). One of each per project.
 */
@Entity('project_email_templates')
@Index('UQ_project_email_templates_project_kind', ['projectId', 'kind'], { unique: true })
export class ProjectEmailTemplate extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  /** DEMAND | CLIENT_REPORT (EMAIL_TEMPLATE_KINDS). */
  @Column({ type: 'varchar', length: 20, default: 'DEMAND' })
  kind: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ type: 'varchar', length: 300 })
  subject: string;

  @Column({ type: 'text' })
  body: string;

  /** Recipients (the client's, in the daily report; the demand goes to the executor). */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  to: string[];

  /** Team in copy. */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  cc: string[];

  /** Table columns, in order (keys of EMAIL_COLUMNS or REPORT_COLUMNS, by kind). */
  @Column({ type: 'text', array: true })
  columns: string[];
}
