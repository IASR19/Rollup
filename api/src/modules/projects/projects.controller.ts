import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequirePermissions,
  RequireSuperAdmin,
} from '../auth/decorators/permissions.decorator';
import { FilesService } from '../files/files.service';
import {
  CreateProjectDto,
  NamedListDto,
  PipelineDto,
  TargetDto,
  UpdateProjectDto,
} from './dto/project.dto';
import { LookupsService } from './lookups.service';
import { MeetingReportService } from './meeting-report.service';
import { ProjectsService } from './projects.service';
import { ProjectsOverviewService } from './projects-overview.service';

@ApiTags('projects')
@ApiBearerAuth()
@RequireAdmin()
@Controller('projects')
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly meetingReport: MeetingReportService,
    private readonly overviewService: ProjectsOverviewService,
    private readonly files: FilesService,
  ) {}

  @Get()
  @RequirePermissions(Permission.OVERSIGHT_READ)
  list() {
    return this.projects.list();
  }

  /** The Visão geral of the active projects (aggregates only: no executor, no money). */
  @Get('overview')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  overview() {
    return this.overviewService.build();
  }

  /** Raw facts for "Exportar para reunião" (no executor names). */
  @Get(':id/meeting-report')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  meetingReportData(@Param('id', ParseUUIDPipe) id: string) {
    return this.meetingReport.build(id);
  }

  /** Premises PDFs of the project (AI pre-review input). Admin and PMO. */
  @Get(':id/premises')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  async premises(@Param('id', ParseUUIDPipe) id: string) {
    await this.projects.ensureExists(id);
    return this.files.premisesView(id);
  }

  @Get(':id')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.projects.get(id, { prices: user.role === UserRole.ADMIN });
  }

  /** Only the superadmin creates projects; the other admins manage the existing ones. */
  @Post()
  @RequireSuperAdmin()
  create(@Body() dto: CreateProjectDto) {
    return this.projects.create(dto);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProjectDto) {
    return this.projects.update(id, dto);
  }

  @Put(':id/pipeline')
  setPipeline(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PipelineDto) {
    return this.projects.setPipeline(id, dto.items);
  }

  @Post(':id/targets')
  addTarget(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TargetDto) {
    return this.projects.addTarget(id, dto);
  }

  @Delete(':id/targets/:targetId')
  @HttpCode(204)
  removeTarget(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('targetId', ParseUUIDPipe) targetId: string,
  ) {
    return this.projects.removeTarget(id, targetId);
  }

  @Put(':id/attachment-fields')
  setAttachmentFields(@Param('id', ParseUUIDPipe) id: string, @Body() dto: NamedListDto) {
    return this.projects.setAttachmentFields(id, dto);
  }

  @Put(':id/rejection-categories')
  setRejectionCategories(@Param('id', ParseUUIDPipe) id: string, @Body() dto: NamedListDto) {
    return this.projects.setRejectionCategories(id, dto);
  }

  @Put(':id/checklists/:deliverableTypeId')
  setChecklist(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('deliverableTypeId', ParseUUIDPipe) deliverableTypeId: string,
    @Body() dto: NamedListDto,
  ) {
    return this.projects.setChecklist(id, deliverableTypeId, dto);
  }
}

/** Names for filters (admin and PMO). Partner companies are listed for the admin only. */
@ApiTags('lookups')
@ApiBearerAuth()
@Controller('lookups')
export class LookupsController {
  constructor(private readonly lookups: LookupsService) {}

  @RequirePermissions(Permission.DASHBOARDS_READ)
  @Get()
  get(@CurrentUser() user: ClsUser) {
    return this.lookups.get(user.role === UserRole.ADMIN);
  }
}
