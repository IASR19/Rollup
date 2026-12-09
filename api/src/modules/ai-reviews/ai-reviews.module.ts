import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiCreditTopup } from '../ai-admin/entities/ai-credit-topup.entity';
import { AiFindingTopic } from '../ai-admin/entities/ai-finding-topic.entity';
import { AiUsageEntry } from '../ai-admin/entities/ai-usage-entry.entity';
import { AiReviewsController } from './ai-reviews.controller';
import { AiReviewsService } from './ai-reviews.service';
import { AiReview } from './entities/ai-review.entity';
import { AiReviewFinding } from './entities/ai-review-finding.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AiReview,
      AiReviewFinding,
      AiFindingTopic,
      AiUsageEntry,
      AiCreditTopup,
    ]),
  ],
  controllers: [AiReviewsController],
  providers: [AiReviewsService],
  exports: [AiReviewsService],
})
export class AiReviewsModule {}
