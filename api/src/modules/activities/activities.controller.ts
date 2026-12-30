import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequirePermissions,
} from '../auth/decorators/permissions.decorator';
import { ActivitiesService } from './activities.service';
import {
  ActivityListQuery,
  AddCommentDto,
  AssignActivitiesDto,
  DeleteActivitiesDto,
  FlowDto,
  ForecastDto,
  MoveActivityDto,
  OpenPendencyDto,
  PlanDatesDto,
  ResolvePendencyDto,
  SetColumnDto,
  TransitionDto,
  UpdateActivityDto,
} from './dto/activity.dto';

/**
 * Activities (Kanban cards). The service scopes every query: executors only reach their own
 * activities, whatever ids or filters they send.
 */
@ApiTags('activities')
@ApiBearerAuth()
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  /** Admin board (every executor); the PMO reads it too. */
  @Get()
  @RequirePermissions(Permission.OVERSIGHT_READ)
  board(@Query() q: ActivityListQuery, @CurrentUser() user: ClsUser) {
    return this.activities.list(q, user);
  }

  /** Assigns (or unassigns) the executor of the tasks selected on the board. */
  @Post('assign')
  @HttpCode(200)
  @RequireAdmin()
  assign(@Body() dto: AssignActivitiesDto, @CurrentUser() user: ClsUser) {
    return this.activities.assign(dto, user);
  }

  /** Planned dates of many tasks at once (spreadsheet exported from the board, edited, imported). */
  @Post('dates')
  @HttpCode(200)
  @RequireAdmin()
  planDates(@Body() dto: PlanDatesDto, @CurrentUser() user: ClsUser) {
    return this.activities.planDates(dto, user);
  }

  /**
   * Deletes (logically) the tasks selected on the board. A task already in a payment to the
   * executor is kept; a deleted task is never created again by the pipeline.
   */
  @Post('delete')
  @HttpCode(200)
  @RequireAdmin()
  remove(@Body() dto: DeleteActivitiesDto, @CurrentUser() user: ClsUser) {
    return this.activities.remove(dto, user);
  }

  /** "Minhas atividades": the executor's own activities. */
  @Get('mine')
  @RequirePermissions(Permission.ASSIGNED_WORK)
  mine(@Query() q: ActivityListQuery, @CurrentUser() user: ClsUser) {
    return this.activities.list(q, user);
  }

  @Get('mine/summary')
  @RequirePermissions(Permission.ASSIGNED_WORK)
  summary(@CurrentUser() user: ClsUser) {
    return this.activities.summary(user);
  }

  @Get(':id')
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.activities.get(id, user);
  }

  /** Start, deliver, review, client answer… (who may do what is decided by the pipeline rules). */
  @Post(':id/transitions')
  @HttpCode(200)
  @RequirePermissions(Permission.ASSIGNED_WORK)
  transition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.transition(id, dto, user);
  }

  @Put(':id/forecast')
  @RequirePermissions(Permission.ASSIGNED_WORK)
  forecast(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ForecastDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.setForecast(id, dto, user);
  }

  @Patch(':id')
  @RequireAdmin()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateActivityDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.update(id, dto, user);
  }

  /** Board: the admin moves the card to a later column in the executor's place. */
  @Post(':id/move')
  @HttpCode(200)
  @RequireAdmin()
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveActivityDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.move(id, dto, user);
  }

  /**
   * Puts the card in a created column of its step, or takes it out. Open to every role because the
   * column itself says who may (decision I126); nobody is included by default.
   */
  @Put(':id/column')
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  setColumn(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetColumnDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.setColumn(id, dto, user);
  }

  /** Discussion of the task: its own messages and those of the earlier steps of the site. */
  @Get(':id/comments')
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  comments(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.activities.comments(id, user);
  }

  /** The executor (own tasks) and every admin may comment; the PMO only reads. */
  @Post(':id/comments')
  @RequirePermissions(Permission.ASSIGNED_WORK)
  addComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddCommentDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.addComment(id, dto, user);
  }

  /** Stops the task until the problem is solved (executors: their own tasks only). */
  @Post(':id/pendency')
  @HttpCode(200)
  @RequirePermissions(Permission.ASSIGNED_WORK)
  openPendency(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OpenPendencyDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.openPendency(id, dto, user);
  }

  @Post(':id/pendency/resolve')
  @HttpCode(200)
  @RequireAdmin()
  resolvePendency(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolvePendencyDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.resolvePendency(id, dto, user);
  }

  /** Releases the delivery before the previous step is approved (parallel work). */
  @Post(':id/release')
  @HttpCode(200)
  @RequireAdmin()
  release(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.activities.release(id, user);
  }

  /** Site flow: step already completed before Rollup, not applicable, or back in the flow. */
  @Put(':id/flow')
  @RequireAdmin()
  setFlow(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FlowDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.activities.setFlow(id, dto.status, user);
  }
}
