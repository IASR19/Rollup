import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { ChatConversation } from './chat-conversation.entity';

export type ChatMessageRole = 'USER' | 'BOT';
export const CHAT_MESSAGE_ROLES: ChatMessageRole[] = ['USER', 'BOT'];

/** State of the answer to a question (USER rows only). */
export type ChatMessageStatus = 'QUEUED' | 'PROCESSING' | 'DONE' | 'FAILED';
export const CHAT_MESSAGE_STATUSES: ChatMessageStatus[] = [
  'QUEUED',
  'PROCESSING',
  'DONE',
  'FAILED',
];

/**
 * One bubble of a Rollup Bot conversation. A question (USER) is also the queue row of the
 * analysis service (status, attempts, lease); its answer is a BOT row pointing back to it.
 */
@Entity('chat_messages')
@Index('IDX_chat_messages_conversation', ['conversationId', 'createdAt'])
@Index('IDX_chat_messages_queue', ['status', 'requestedAt'])
@Check(
  'CHK_chat_messages_role',
  `(role = 'USER' AND status IS NOT NULL AND requested_at IS NOT NULL AND reply_to_id IS NULL) OR (role = 'BOT' AND status IS NULL AND reply_to_id IS NOT NULL)`,
)
export class ChatMessage extends BaseEntity {
  @Column({ name: 'conversation_id', type: 'uuid' })
  conversationId: string;

  @ManyToOne(() => ChatConversation, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'conversation_id' })
  conversation?: ChatConversation;

  @Column({ type: 'enum', enum: CHAT_MESSAGE_ROLES, enumName: 'chat_message_role' })
  role: ChatMessageRole;

  /** The question or the answer (markdown for the bot); may be empty for a question with files. */
  @Column({ type: 'text', default: '' })
  text: string;

  /** BOT: the question it answers. */
  @Column({ name: 'reply_to_id', type: 'uuid', nullable: true })
  replyToId: string | null;

  @ManyToOne(() => ChatMessage, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'reply_to_id' })
  replyTo?: ChatMessage | null;

  @Column({
    type: 'enum',
    enum: CHAT_MESSAGE_STATUSES,
    enumName: 'chat_message_status',
    nullable: true,
  })
  status: ChatMessageStatus | null;

  /** Why the answer failed (TIMEOUT, AI_ERROR, FILE_UNREADABLE, PREMISES_TOO_LARGE, NO_PREMISES, INTERNAL). */
  @Column({ name: 'error_code', type: 'varchar', length: 40, nullable: true })
  errorCode: string | null;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  @Column({ name: 'requested_at', type: 'timestamptz', nullable: true })
  requestedAt: Date | null;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true })
  finishedAt: Date | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  model: string | null;

  /** Prompt tokens of the answer (input + cache writes + cache reads). */
  @Column({ name: 'input_tokens', type: 'int', nullable: true })
  inputTokens: number | null;

  @Column({ name: 'output_tokens', type: 'int', nullable: true })
  outputTokens: number | null;

  /** Premises (PREMISES files of the project) the answer was based on. */
  @Column({ name: 'premises_file_ids', type: 'uuid', array: true, default: () => `'{}'` })
  premisesFileIds: string[];
}
