import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequireSuperAdmin,
} from '../auth/decorators/permissions.decorator';
import { EmailTemplateDto, SignalQuery } from './dto/email-signal.dto';
import { EmailSignalService } from './email-signal.service';
import { EmailTemplatesService } from './email-templates.service';

/** Controle de e-mail: the per-project templates. Superadmin only (decision I109). */
@ApiTags('email-templates')
@ApiBearerAuth()
@RequireAdmin()
@RequireSuperAdmin()
@Controller('email-templates')
export class EmailTemplatesController {
  constructor(private readonly templates: EmailTemplatesService) {}

  @Get()
  list() {
    return this.templates.list();
  }

  @Get(':projectId')
  get(@Param('projectId', ParseUUIDPipe) projectId: string) {
    return this.templates.get(projectId);
  }

  @Put(':projectId')
  save(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: EmailTemplateDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.templates.save(projectId, dto, user.id);
  }
}

/** "Sinalizar via e-mail": the executor's demand as a preview or as an Outlook draft. Admin only. */
@ApiTags('email-signal')
@ApiBearerAuth()
@RequireAdmin()
@Controller('email-signal')
export class EmailSignalController {
  constructor(private readonly signal: EmailSignalService) {}

  @Get('preview')
  preview(@Query() q: SignalQuery) {
    return this.signal.preview(q);
  }

  @Get('eml')
  async eml(@Query() q: SignalQuery, @Res() res: Response) {
    const { fileName, content } = await this.signal.eml(q);
    res.setHeader('Content-Type', 'message/rfc822');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(content);
  }
}
