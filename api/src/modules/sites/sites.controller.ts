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
import { Throttle } from '@nestjs/throttler';

import { Permission } from '../../common/auth/permissions';
import { RequireAdmin, RequirePermissions } from '../auth/decorators/permissions.decorator';
import {
  BulkSitesDto,
  CreateSiteDto,
  ImportSitesDto,
  SiteListQuery,
  UpdateSiteDto,
} from './dto/site.dto';
import { SitesService } from './sites.service';

@ApiTags('sites')
@ApiBearerAuth()
@RequireAdmin()
@Controller('sites')
export class SitesController {
  constructor(private readonly sites: SitesService) {}

  @Get()
  @RequirePermissions(Permission.OVERSIGHT_READ)
  list(@Query() q: SiteListQuery) {
    return this.sites.list(q);
  }

  /** Ids of every site matching the filters (select all across pages). */
  @Get('ids')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  async ids(@Query() q: SiteListQuery) {
    return { ids: await this.sites.listIds(q) };
  }

  @Get(':id')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.sites.get(id);
  }

  @Post()
  create(@Body() dto: CreateSiteDto) {
    return this.sites.create(dto);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSiteDto) {
    return this.sites.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.sites.remove(id);
  }

  @Post('bulk')
  @HttpCode(200)
  bulk(@Body() dto: BulkSitesDto) {
    return this.sites.bulk(dto);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('import/validate')
  @HttpCode(200)
  validateImport(@Body() dto: ImportSitesDto) {
    return this.sites.validateImport(dto);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('import/commit')
  @HttpCode(200)
  commitImport(@Body() dto: ImportSitesDto) {
    return this.sites.commitImport(dto);
  }
}
