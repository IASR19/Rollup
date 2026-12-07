import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ActivitiesController } from './activities.controller';
import { ActivitiesService } from './activities.service';
import { ActivityPlanningService } from './activity-planning.service';
import { Activity, ActivityEvent } from './entities/activity.entities';

@Module({
  imports: [TypeOrmModule.forFeature([Activity, ActivityEvent])],
  controllers: [ActivitiesController],
  providers: [ActivityPlanningService, ActivitiesService],
  exports: [ActivityPlanningService, ActivitiesService],
})
export class ActivitiesModule {}
