import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiReviewsModule } from '../ai-reviews/ai-reviews.module';
import { BoardModule } from '../board/board.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ActivityPendencyService } from './activity-pendency.service';
import { ActivityPlanningService } from './activity-planning.service';
import { Activity, ActivityEvent } from './entities/activity.entities';

@Module({
  imports: [TypeOrmModule.forFeature([Activity, ActivityEvent]), AiReviewsModule, BoardModule],
  controllers: [ActivitiesController],
  providers: [ActivityPlanningService, ActivityPendencyService, ActivitiesService],
  exports: [ActivityPlanningService, ActivitiesService],
})
export class ActivitiesModule {}
