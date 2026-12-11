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
import { AuxDocsService } from './aux-docs.service';
import {
  AuxFolderQuery,
  CreateAuxFolderDto,
  EnsureAuxPathDto,
  RenameAuxFolderDto,
} from './dto/aux-docs.dto';

/**
 * "Docs auxiliares" of the projects. Reading and downloading: admin, PMO and executors (only the
 * projects they may look at, checked in the service). Organising folders: admin. The documents
 * themselves go up through /files/uploads (purpose AUX_DOC) and are deleted with DELETE /files/:id.
 */
@ApiTags('aux-docs')
@ApiBearerAuth()
@Controller('aux-docs')
export class AuxDocsController {
  constructor(private readonly docs: AuxDocsService) {}

  @Get('projects')
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  projects(@CurrentUser() user: ClsUser) {
    return this.docs.projects(user);
  }

  @Get('projects/:projectId')
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  folder(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() q: AuxFolderQuery,
    @CurrentUser() user: ClsUser,
  ) {
    return this.docs.folder(user, projectId, q.folderId ?? null);
  }

  /** Every document under the folder, with its relative path ("Baixar pasta"). */
  @Get('projects/:projectId/tree')
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  tree(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() q: AuxFolderQuery,
    @CurrentUser() user: ClsUser,
  ) {
    return this.docs.tree(user, projectId, q.folderId ?? null);
  }

  @Post('folders')
  @RequireAdmin()
  createFolder(@Body() dto: CreateAuxFolderDto, @CurrentUser() user: ClsUser) {
    return this.docs.createFolder(user, dto);
  }

  @Post('folders/path')
  @HttpCode(200)
  @RequireAdmin()
  ensurePath(@Body() dto: EnsureAuxPathDto, @CurrentUser() user: ClsUser) {
    return this.docs.ensurePath(user, dto);
  }

  @Patch('folders/:id')
  @RequireAdmin()
  renameFolder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RenameAuxFolderDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.docs.renameFolder(user, id, dto);
  }

  @Delete('folders/:id')
  @HttpCode(204)
  @RequireAdmin()
  removeFolder(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.docs.removeFolder(user, id);
  }
}
