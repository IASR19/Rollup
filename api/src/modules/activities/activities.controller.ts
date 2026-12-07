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
  ForecastDto,
  TransitionDto,
  UpdateActivityDto,
} from './dto/activity.dto';

/**
 * Activities (Kanban cards). The service scopes every query: partners only reach activities of
 * their own company, whatever ids or filters they send.
 */
@ApiTags('activities')
@ApiBearerAuth()
@Controller('activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  /** Admin board (every company). */
  @Get()
  @RequireAdmin()
  board(@Query() q: ActivityListQuery, @CurrentUser() user: ClsUser) {
    return this.activities.list(q, user);
  }

  /** "Minhas atividades": activities of the user's company. */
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
  @RequirePermissions(Permission.ASSIGNED_WORK)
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
}
