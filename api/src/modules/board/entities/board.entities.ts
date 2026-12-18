import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Project } from '../../projects/entities/project.entities';
import type { BoardRole, ColumnField, ColumnRequirement } from '../board.rules';

/** A column the superadmin created on a project's board (see board.rules.ts). */
@Entity('board_columns')
@Index('IDX_board_columns_project', ['projectId'])
export class BoardColumn extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ type: 'varchar', length: 60 })
  title: string;

  /** Step of the flow its cards are in (ActivityState; never PENDING). */
  @Column({ name: 'base_state', type: 'varchar', length: 20 })
  baseState: string;

  @Column({ name: 'put_roles', type: 'text', array: true, default: () => "'{}'" })
  putRoles: BoardRole[];

  @Column({ name: 'put_user_ids', type: 'uuid', array: true, default: () => "'{}'" })
  putUserIds: string[];

  @Column({ name: 'view_roles', type: 'text', array: true, default: () => "'{}'" })
  viewRoles: BoardRole[];

  @Column({ name: 'view_user_ids', type: 'uuid', array: true, default: () => "'{}'" })
  viewUserIds: string[];

  @Column({ name: 'take_roles', type: 'text', array: true, default: () => "'{}'" })
  takeRoles: BoardRole[];

  @Column({ name: 'take_user_ids', type: 'uuid', array: true, default: () => "'{}'" })
  takeUserIds: string[];

  /** What the task must have to enter (COLUMN_REQUIREMENTS). */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  requires: ColumnRequirement[];

  /** What is filled in when a card enters. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  fields: ColumnField[];
}

/** How a project shows its board: the order of every column (a state or a `board_columns` id). */
@Entity('project_boards')
@Index('UQ_project_boards_project', ['projectId'], { unique: true })
export class ProjectBoard extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ name: 'column_order', type: 'text', array: true })
  columnOrder: string[];
}
