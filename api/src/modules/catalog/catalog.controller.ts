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
import { ValidationException } from '../../common/exceptions';
import { RequireAdmin, RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CatalogService } from './catalog.service';
import {
  DeliverableTypeDto,
  HolidayDto,
  ScopeDto,
  SettingsDto,
  UpdateDeliverableTypeDto,
  UpdateScopeDto,
} from './dto/catalog.dto';

/** Global catalogs and settings (admin). */
@ApiTags('catalog')
@ApiBearerAuth()
@RequireAdmin()
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('scopes')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  scopes() {
    return this.catalog.listScopes();
  }

  @Post('scopes')
  createScope(@Body() dto: ScopeDto) {
    return this.catalog.createScope(dto);
  }

  @Patch('scopes/:id')
  updateScope(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateScopeDto) {
    return this.catalog.updateScope(id, dto);
  }

  @Get('deliverable-types')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  deliverableTypes() {
    return this.catalog.listDeliverableTypes();
  }

  @Post('deliverable-types')
  createDeliverableType(@Body() dto: DeliverableTypeDto) {
    return this.catalog.createDeliverableType(dto);
  }

  @Patch('deliverable-types/:id')
  updateDeliverableType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeliverableTypeDto,
  ) {
    return this.catalog.updateDeliverableType(id, dto);
  }

  /** How many projects and open tasks start requiring the pre-review if the type is turned on. */
  @Get('deliverable-types/:id/ai-impact')
  aiImpact(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.aiImpact(id);
  }

  @Get('holidays')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  holidays() {
    return this.catalog.listHolidays();
  }

  @Put('holidays')
  addHoliday(@Body() dto: HolidayDto) {
    return this.catalog.addHoliday(dto);
  }

  @Delete('holidays/:date')
  @HttpCode(204)
  removeHoliday(@Param('date') date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new ValidationException({ date: ['Data inválida.'] });
    return this.catalog.removeHoliday(date);
  }

  @Get('settings')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  settings() {
    return this.catalog.settingsView();
  }

  @Patch('settings')
  updateSettings(@Body() dto: SettingsDto) {
    return this.catalog.updateSettings(dto);
  }
}
