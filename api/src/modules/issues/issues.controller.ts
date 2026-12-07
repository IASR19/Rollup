import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { CreateIssueDto, IssueListQuery, ResolveIssueDto, UpdateIssueDto } from './dto/issue.dto';
import { IssuesService } from './issues.service';

/** Pendências. Partners are scoped to their own activities in the service. */
@ApiTags('issues')
@ApiBearerAuth()
@Controller('issues')
export class IssuesController {
  constructor(private readonly issues: IssuesService) {}

  @Get()
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  list(@Query() q: IssueListQuery, @CurrentUser() user: ClsUser) {
    return this.issues.list(q, user);
  }

  @Post()
  @RequirePermissions(Permission.ASSIGNED_WORK)
  create(@Body() dto: CreateIssueDto, @CurrentUser() user: ClsUser) {
    return this.issues.create(dto, user);
  }

  @Patch(':id')
  @RequireAdmin()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIssueDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.issues.update(id, dto, user);
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @RequirePermissions(Permission.ASSIGNED_WORK)
  resolve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveIssueDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.issues.resolve(id, dto, user);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @RequireAdmin()
  reopen(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.issues.reopen(id, user);
  }
}
