import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Project } from '../../projects/entities/project.entities';
import { User } from '../../users/entities/user.entity';

/**
 * A person's Rollup Bot conversation (session) about one project. A person may keep several per
 * project: each one is answered with its own history only.
 */
@Entity('chat_conversations')
@Index('IDX_chat_conversations_user_project', ['userId', 'projectId', 'createdAt'], {
  where: 'deleted_at IS NULL',
})
export class ChatConversation extends BaseEntity {
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  /** Up to when the owner has seen the bot's answers (the "new answer" marker of the menu). */
  @Column({ name: 'last_read_at', type: 'timestamptz', nullable: true })
  lastReadAt: Date | null;
}
