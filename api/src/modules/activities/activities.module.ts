import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiReviewsModule } from '../ai-reviews/ai-reviews.module';
import { BoardModule } from '../board/board.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ActivityCommentsService } from './activity-comments.service';
import { ActivityPendencyService } from './activity-pendency.service';
import { ActivityPlanningService } from './activity-planning.service';
import { Activity, ActivityComment, ActivityEvent } from './entities/activity.entities';

@Module({
  imports: [
    TypeOrmModule.forFeature([Activity, ActivityComment, ActivityEvent]),
    AiReviewsModule,
    BoardModule,
  ],
  controllers: [ActivitiesController],
  providers: [
    ActivityPlanningService,
    ActivityPendencyService,
    ActivityCommentsService,
    ActivitiesService,
  ],
  exports: [ActivityPlanningService, ActivitiesService],
})
export class ActivitiesModule {}
