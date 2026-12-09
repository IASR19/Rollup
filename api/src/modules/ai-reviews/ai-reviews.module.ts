import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiReviewsController } from './ai-reviews.controller';
import { AiReviewsService } from './ai-reviews.service';
import { AiReview } from './entities/ai-review.entity';
import { AiReviewFinding } from './entities/ai-review-finding.entity';

@Module({
  imports: [TypeOrmModule.forFeature([AiReview, AiReviewFinding])],
  controllers: [AiReviewsController],
  providers: [AiReviewsService],
  exports: [AiReviewsService],
})
export class AiReviewsModule {}
