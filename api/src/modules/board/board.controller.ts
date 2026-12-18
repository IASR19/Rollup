import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequirePermissions,
  RequireSuperAdmin,
} from '../auth/decorators/permissions.decorator';
import { BoardService } from './board.service';
import { BoardColumnDto, BoardOrderDto, CopyBoardDto } from './dto/board.dto';

/** A project's board: its columns and their order. Only the superadmin configures it. */
@ApiTags('board')
@ApiBearerAuth()
@Controller('projects/:projectId/board')
export class BoardController {
  constructor(private readonly board: BoardService) {}

  /** The columns the caller sees (admin and PMO), never who each rule names. */
  @Get()
  @RequirePermissions(Permission.OVERSIGHT_READ)
  view(@Param('projectId', ParseUUIDPipe) projectId: string, @CurrentUser() user: ClsUser) {
    return this.board.view(projectId, user);
  }

  @Get('config')
  @RequireSuperAdmin()
  config(@Param('projectId', ParseUUIDPipe) projectId: string) {
    return this.board.config(projectId);
  }

  @Put('order')
  @RequireSuperAdmin()
  order(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: BoardOrderDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.board.setOrder(projectId, dto.keys, user);
  }

  @Post('copy')
  @HttpCode(200)
  @RequireSuperAdmin()
  copy(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CopyBoardDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.board.copyFrom(projectId, dto.fromProjectId, user);
  }

  @Post('columns')
  @RequireSuperAdmin()
  create(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: BoardColumnDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.board.create(projectId, dto, user);
  }

  @Put('columns/:columnId')
  @RequireSuperAdmin()
  update(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('columnId', ParseUUIDPipe) columnId: string,
    @Body() dto: BoardColumnDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.board.update(projectId, columnId, dto, user);
  }

  /** Its cards go back to the column of their step. */
  @Delete('columns/:columnId')
  @RequireSuperAdmin()
  remove(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('columnId', ParseUUIDPipe) columnId: string,
    @CurrentUser() user: ClsUser,
  ) {
    return this.board.remove(projectId, columnId, user);
  }
}
