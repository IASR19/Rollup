import { Column, Entity, Index } from 'typeorm';

import { ImmutableEntity } from '../../../common/entities/base.entity';

/** Recurring theme of AI findings, used to group them in the admin view. */
@Entity('ai_finding_topics')
@Index('UQ_ai_finding_topics_normalized', ['normalizedName'], { unique: true })
export class AiFindingTopic extends ImmutableEntity {
  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ name: 'normalized_name', type: 'varchar', length: 80 })
  normalizedName: string;
}
