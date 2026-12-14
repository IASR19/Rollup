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
import { Throttle } from '@nestjs/throttler';

import { Permission } from '../../common/auth/permissions';
import { RequireAdmin, RequirePermissions } from '../auth/decorators/permissions.decorator';
import {
  PmoExecutiveProjectDto,
  PmoFilterQuery,
  PmoImportDto,
  PmoNoteDto,
  PmoOverviewQuery,
  PmoPullDto,
  PmoSlicerQuery,
  PmoWorkDecisionDto,
} from './dto/pmo.dto';
import { PmoService } from './pmo.service';
import { PmoWorkService } from './pmo-work.service';

/**
 * The admin's view of the PMO spreadsheet (numbers, PMTS list, bringing PMTS into projects). The
 * Painel replica (aggregates only) is also read by the PMO account.
 */
@ApiTags('pmo')
@ApiBearerAuth()
@RequireAdmin()
@Controller('pmo')
export class PmoController {
  constructor(
    private readonly pmo: PmoService,
    private readonly work: PmoWorkService,
  ) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('imports')
  @HttpCode(200)
  import(@Body() dto: PmoImportDto) {
    return this.pmo.import(dto);
  }

  @Get('imports')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  imports() {
    return this.pmo.imports();
  }

  @RequirePermissions(Permission.DASHBOARDS_READ)
  @Get('panel')
  panel(@Query() q: PmoSlicerQuery) {
    return this.pmo.panel(q);
  }

  /** The Visão geral: the sheet grouped by project, and the Pré-Solução queue (aggregates only). */
  @Get('overview')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  overview(@Query() q: PmoOverviewQuery) {
    return this.pmo.overview(q);
  }

  @Get('summary')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  summary(@Query() q: PmoFilterQuery) {
    return this.pmo.summary(q);
  }

  @Get('sites')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  list(@Query() q: PmoFilterQuery) {
    return this.pmo.list(q);
  }

  @Get('sites/ids')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  ids(@Query() q: PmoFilterQuery) {
    return this.pmo.selectableIds(q);
  }

  /** Admin only (the controller's default): the PMO account reads the mark but does not change it. */
  @Patch('sites/:id/executive-project')
  setExecutiveProject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PmoExecutiveProjectDto) {
    return this.pmo.setExecutiveProject(id, dto);
  }

  /** "Fazer?" (internal control). Admin only: the PMO account reads it in the list and history. */
  @Patch('sites/:id/work')
  setWork(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PmoWorkDecisionDto) {
    return this.work.setDecision(id, dto);
  }

  @Get('sites/:id/work-notes')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  workNotes(@Param('id', ParseUUIDPipe) id: string) {
    return this.work.notes(id);
  }

  @Post('sites/:id/work-notes')
  addWorkNote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PmoNoteDto) {
    return this.work.addNote(id, dto);
  }

  @Get('by-site/:siteId')
  @RequirePermissions(Permission.OVERSIGHT_READ)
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
