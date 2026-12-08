import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttachmentField,
  ChecklistItem,
  Project,
  ProjectDeliverable,
  RejectionCategory,
  Target,
} from './entities/project.entities';
import { LookupsService } from './lookups.service';
import { MeetingReportService } from './meeting-report.service';
import { PipelineSyncService } from './pipeline-sync.service';
import { LookupsController, ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { ProjectsOverviewService } from './projects-overview.service';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Project,
      ProjectDeliverable,
      Target,
      RejectionCategory,
      ChecklistItem,
      AttachmentField,
    ]),
  ],
  controllers: [ProjectsController, LookupsController],
  providers: [
    ProjectsService,
    PipelineSyncService,
    LookupsService,
    MeetingReportService,
    ProjectsOverviewService,
  ],
  exports: [ProjectsService, PipelineSyncService],
})
export class ProjectsModule {}
