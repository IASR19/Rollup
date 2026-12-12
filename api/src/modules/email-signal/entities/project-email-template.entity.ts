import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Project } from '../../projects/entities/project.entities';

/** The project's e-mail for "Sinalizar via e-mail" (decision I109), edited by the superadmin. */
@Entity('project_email_templates')
@Index('UQ_project_email_templates_project', ['projectId'], { unique: true })
export class ProjectEmailTemplate extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ type: 'varchar', length: 300 })
  subject: string;

  @Column({ type: 'text' })
  body: string;

  /** Team in copy. */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  cc: string[];

  /** Table columns, in order (keys of EMAIL_COLUMNS). */
  @Column({ type: 'text', array: true })
  columns: string[];
}
