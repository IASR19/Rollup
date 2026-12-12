import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import { CurrentUser, RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CompleteUploadDto, PartNumbersDto, StartUploadDto } from './dto/file.dto';
import { FilesService } from './files.service';

/**
 * Resumable uploads straight to object storage (multipart + presigned URLs) and signed downloads.
 * Partners only reach files of activities of their own company (checked in the service).
 */
@ApiTags('files')
@ApiBearerAuth()
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post('uploads')
  @RequirePermissions(Permission.ASSIGNED_WORK)
  start(@Body() dto: StartUploadDto, @CurrentUser() user: ClsUser) {
    return this.files.startUpload(dto, user);
  }

  @Post(':id/parts')
  @HttpCode(200)
  @RequirePermissions(Permission.ASSIGNED_WORK)
  partUrls(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PartNumbersDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.files.partUrls(id, dto.partNumbers, user);
  }

  @Get(':id/parts')
  @RequirePermissions(Permission.ASSIGNED_WORK)
  uploadedParts(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.files.uploadedParts(id, user);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermissions(Permission.ASSIGNED_WORK)
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteUploadDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.files.complete(id, dto, user);
  }

  @Delete(':id/upload')
  @HttpCode(204)
  @RequirePermissions(Permission.ASSIGNED_WORK)
  abort(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.files.abort(id, user);
  }

  /** Short-lived signed link (5 min); every download is audited. */
  @Get(':id/download')
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  download(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.files.download(id, user);
  }

  /** Logical delete (the object is kept). Executors: own submissions while in progress (service). */
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(Permission.ASSIGNED_WORK)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.files.remove(id, user);
  }
}
