import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ActivityPlanningService } from './activity-planning.service';
import { Activity, ActivityEvent } from './entities/activity.entities';

@Module({
  imports: [TypeOrmModule.forFeature([Activity, ActivityEvent])],
  providers: [ActivityPlanningService],
  exports: [ActivityPlanningService],
})
export class ActivitiesModule {}
