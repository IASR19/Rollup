import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { ImmutableEntity } from '../../../common/entities/base.entity';
import { AiReview } from '../../ai-reviews/entities/ai-review.entity';
import { ChatMessage } from '../../chat/entities/chat-message.entity';

/**
 * Cost ledger of the AI: one row per call; `created_at` is the date of the entry. A call belongs
 * to a pre-review or to a Rollup Bot question, never both.
 */
@Entity('ai_usage_entries')
@Index('IDX_ai_usage_entries_review', ['aiReviewId'])
@Index('IDX_ai_usage_entries_chat_message', ['chatMessageId'])
@Check('CHK_ai_usage_entries_owner', 'num_nonnulls(ai_review_id, chat_message_id) = 1')
@Index('IDX_ai_usage_entries_created', ['createdAt'])
export class AiUsageEntry extends ImmutableEntity {
  @Column({ name: 'ai_review_id', type: 'uuid', nullable: true })
  aiReviewId: string | null;

  @ManyToOne(() => AiReview, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'ai_review_id' })
  aiReview?: AiReview | null;

  /** The Rollup Bot question (USER message) this call answered. */
  @Column({ name: 'chat_message_id', type: 'uuid', nullable: true })
  chatMessageId: string | null;

  @ManyToOne(() => ChatMessage, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'chat_message_id' })
  chatMessage?: ChatMessage | null;

  @Column({ type: 'varchar', length: 60 })
  model: string;

  @Column({ name: 'input_tokens', type: 'int', default: 0 })
  inputTokens: number;

  @Column({ name: 'cache_write_tokens', type: 'int', default: 0 })
  cacheWriteTokens: number;

  @Column({ name: 'cache_read_tokens', type: 'int', default: 0 })
  cacheReadTokens: number;

  @Column({ name: 'output_tokens', type: 'int', default: 0 })
  outputTokens: number;

  /** bigint comes back as string. */
  @Column({ name: 'cost_micro_usd', type: 'bigint' })
  costMicroUsd: string;

  /** True when the model had no price and Opus 5.5's was used. */
  @Column({ name: 'price_estimated', type: 'boolean', default: false })
  priceEstimated: boolean;
}
