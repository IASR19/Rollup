import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { AiFindingTopic } from '../../ai-admin/entities/ai-finding-topic.entity';
import { AiReview } from './ai-review.entity';

export enum AiFindingSeverity {
  IMPORTANT = 'IMPORTANT',
  RECOMMENDED = 'RECOMMENDED',
}

/** One point raised by the AI pre-review. */
@Entity('ai_review_findings')
@Index('IDX_ai_review_findings_review', ['aiReviewId'])
@Index('IDX_ai_review_findings_topic', ['topicId'])
export class AiReviewFinding extends BaseEntity {
  @Column({ name: 'ai_review_id', type: 'uuid' })
  aiReviewId: string;

  @ManyToOne(() => AiReview, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'ai_review_id' })
  aiReview?: AiReview;

  @Column({ type: 'int' })
  position: number;

  @Column({ type: 'enum', enum: AiFindingSeverity, enumName: 'ai_finding_severity' })
  severity: AiFindingSeverity;

  @Column({ type: 'varchar', length: 120 })
  section: string;

  @Column({ type: 'varchar', length: 200 })
  location: string;

  @Column({ type: 'text' })
  problem: string;

  @Column({ type: 'text', nullable: true })
  premise: string | null;

  @Column({ type: 'text' })
  suggestion: string;

  @Column({ name: 'topic_id', type: 'uuid', nullable: true })
  topicId: string | null;

  @ManyToOne(() => AiFindingTopic, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'topic_id' })
  topic?: AiFindingTopic | null;
}
