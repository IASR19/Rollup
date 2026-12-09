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
import { UnauthorizedOperationException, ValidationException } from '../../common/exceptions';
import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequirePermissions,
  RequireSuperAdmin,
} from '../auth/decorators/permissions.decorator';
import { CatalogService } from './catalog.service';
import {
  DeliverableTypeDto,
  HolidayDto,
  ScopeDto,
  SettingsDto,
  UpdateDeliverableTypeDto,
  UpdateScopeDto,
} from './dto/catalog.dto';

const AI_FIELDS = [
  'aiReviewCapable',
  'aiFileExtensions',
  'aiReportSheets',
  'aiDocumentDescription',
] as const;

/** The AI settings of a type are part of the AI management: only the superadmin changes them. */
function assertAiFieldsAllowed(
  dto: Partial<Record<(typeof AI_FIELDS)[number], unknown>>,
  user: ClsUser,
) {
  if (!user.superAdmin && AI_FIELDS.some((k) => dto[k] !== undefined))
    throw new UnauthorizedOperationException(
      'Só o superadmin altera a pré-revisão da IA de um documento.',
    );
}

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
  createDeliverableType(@Body() dto: DeliverableTypeDto, @CurrentUser() user: ClsUser) {
    assertAiFieldsAllowed(dto, user);
    return this.catalog.createDeliverableType(dto);
  }

  @Patch('deliverable-types/:id')
  updateDeliverableType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeliverableTypeDto,
    @CurrentUser() user: ClsUser,
  ) {
    assertAiFieldsAllowed(dto, user);
    return this.catalog.updateDeliverableType(id, dto);
  }

  /** How many projects and open tasks start requiring the pre-review if the type is turned on. */
  @Get('deliverable-types/:id/ai-impact')
  @RequireSuperAdmin()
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
