import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { ImmutableEntity } from '../../../common/entities/base.entity';
import { Project } from '../../projects/entities/project.entities';
import { Partner } from './partner.entity';

/**
 * An executor given access to a project by the admin, with or without tasks in it: they see the
 * project's auxiliary documents (templates, premises) and can ask the Rollup Bot about it. Having a
 * task in the project grants the same access on its own; this link is for the rest. Unlinking
 * deletes the row (the audit log keeps who linked and unlinked whom).
 */
@Entity('project_partners')
@Index('UQ_project_partners', ['projectId', 'partnerId'], { unique: true })
@Index('IDX_project_partners_partner', ['partnerId'])
export class ProjectPartner extends ImmutableEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ name: 'partner_id', type: 'uuid' })
  partnerId: string;

  @ManyToOne(() => Partner, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'partner_id' })
  partner?: Partner;
}
