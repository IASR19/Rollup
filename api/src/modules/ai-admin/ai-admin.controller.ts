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

import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequireSuperAdmin,
} from '../auth/decorators/permissions.decorator';
import { AiAdminSettingsService } from './ai-admin-settings.service';
import { AiAdminStatsService } from './ai-admin-stats.service';
import {
  CreateTopupDto,
  DeleteTopupDto,
  EffectivenessQuery,
  MergeTopicDto,
  OverviewQuery,
  RankingsQuery,
  RenameTopicDto,
  UpdateAiSettingsDto,
} from './dto/ai-admin.dto';

/**
 * Gestão de IA: cost, balance, effectiveness and rankings of the AI pre-review. ADMIN only (no
 * OVERSIGHT_READ: the PMO does not see it). No response carries the text of a suggestion.
 */
@ApiTags('ai-admin')
@ApiBearerAuth()
@RequireAdmin()
@RequireSuperAdmin()
@Controller('ai-admin')
export class AiAdminController {
  constructor(
    private readonly stats: AiAdminStatsService,
    private readonly settings: AiAdminSettingsService,
  ) {}

  @Get('overview')
  overview(@Query() q: OverviewQuery) {
    return this.stats.overview(q.month);
  }

  /** Rollup Bot usage of the month (numbers only). */
  @Get('chat')
  chat(@Query() q: OverviewQuery) {
    return this.stats.chat(q.month);
  }

  @Get('effectiveness')
  effectiveness(@Query() q: EffectivenessQuery) {
    return this.stats.effectiveness(q);
  }

  @Get('rankings')
  rankings(@Query() q: RankingsQuery) {
    return this.stats.rankings(q);
  }

  @Get('settings')
  getSettings() {
    return this.settings.view();
  }

  @Patch('settings')
  updateSettings(@Body() dto: UpdateAiSettingsDto) {
    return this.settings.update(dto);
  }

  @Get('topups')
  topups() {
    return this.settings.topups();
  }

  @Post('topups')
  createTopup(@Body() dto: CreateTopupDto) {
    return this.settings.createTopup(dto);
  }

  @Delete('topups/:id')
  @HttpCode(204)
  deleteTopup(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeleteTopupDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.settings.deleteTopup(id, dto, user.id);
  }

  @Get('topics')
  topics() {
    return this.settings.topics();
  }

  @Patch('topics/:id')
  renameTopic(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RenameTopicDto) {
    return this.settings.renameTopic(id, dto.name);
  }

  @Post('topics/:id/merge')
  @HttpCode(200)
  mergeTopic(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MergeTopicDto) {
    return this.settings.mergeTopic(id, dto.intoId);
  }
}
