import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AiReviewsModule } from '../ai-reviews/ai-reviews.module';
import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ActivityPlanningService } from './activity-planning.service';
import { Activity, ActivityEvent } from './entities/activity.entities';

@Module({
  imports: [TypeOrmModule.forFeature([Activity, ActivityEvent]), AiReviewsModule],
  controllers: [ActivitiesController],
  providers: [ActivityPlanningService, ActivitiesService],
  exports: [ActivityPlanningService, ActivitiesService],
})
export class ActivitiesModule {}
