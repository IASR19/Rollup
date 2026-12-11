import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Project } from '../../projects/entities/project.entities';

/**
 * A folder of a project's auxiliary documents ("Docs auxiliares": templates, premises), nested
 * through `parent_id` (null = at the project's root). Files point at their folder
 * (files.aux_folder_id). Deleting is logical and takes the subfolders and files along.
 */
@Entity('aux_folders')
@Index('UQ_aux_folders_root_name', ['projectId', 'name'], {
  unique: true,
  where: 'parent_id IS NULL AND deleted_at IS NULL',
})
@Index('UQ_aux_folders_child_name', ['parentId', 'name'], {
  unique: true,
  where: 'parent_id IS NOT NULL AND deleted_at IS NULL',
})
@Index('IDX_aux_folders_project', ['projectId'])
export class AuxFolder extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ name: 'parent_id', type: 'uuid', nullable: true })
  parentId: string | null;

  @ManyToOne(() => AuxFolder, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'parent_id' })
  parent?: AuxFolder | null;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ name: 'deleted_by', type: 'uuid', nullable: true })
  deletedBy: string | null;
}
