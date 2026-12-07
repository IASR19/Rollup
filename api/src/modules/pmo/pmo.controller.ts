import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { RequireAdmin } from '../auth/decorators/permissions.decorator';
import { PmoFilterQuery, PmoImportDto, PmoPullDto } from './dto/pmo.dto';
import { PmoService } from './pmo.service';

/** The admin's view of the PMO spreadsheet (numbers, PMTS list, bringing PMTS into projects). */
@ApiTags('pmo')
@ApiBearerAuth()
@RequireAdmin()
@Controller('pmo')
export class PmoController {
  constructor(private readonly pmo: PmoService) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('imports')
  @HttpCode(200)
  import(@Body() dto: PmoImportDto) {
    return this.pmo.import(dto);
  }

  @Get('imports')
  imports() {
    return this.pmo.imports();
  }

  @Get('summary')
  summary(@Query() q: PmoFilterQuery) {
    return this.pmo.summary(q);
  }

  @Get('sites')
  list(@Query() q: PmoFilterQuery) {
    return this.pmo.list(q);
  }

  @Get('sites/ids')
  ids(@Query() q: PmoFilterQuery) {
    return this.pmo.selectableIds(q);
  }

  @Get('by-site/:siteId')
  ofSite(@Param('siteId', ParseUUIDPipe) siteId: string) {
    return this.pmo.ofSite(siteId);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('pull')
  @HttpCode(200)
  pull(@Body() dto: PmoPullDto) {
    return this.pmo.pull(dto);
  }
}
