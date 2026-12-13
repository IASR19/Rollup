import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequireSuperAdmin,
} from '../auth/decorators/permissions.decorator';
import { ClientReportService } from './client-report.service';
import {
  ClientReportQuery,
  EmailTemplateDto,
  SignalQuery,
  TemplateKindQuery,
} from './dto/email-signal.dto';
import { EmailSignalService } from './email-signal.service';
import { EmailTemplatesService } from './email-templates.service';

/**
 * Controle de e-mail: the per-project templates, one per kind (?kind=DEMAND, the default, or
 * CLIENT_REPORT). Superadmin only (decisions I109, I115).
 */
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
  get(@Param('projectId', ParseUUIDPipe) projectId: string, @Query() q: TemplateKindQuery) {
    return this.templates.get(projectId, q.kind ?? 'DEMAND');
  }

  @Put(':projectId')
  save(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() q: TemplateKindQuery,
    @Body() dto: EmailTemplateDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.templates.save(projectId, q.kind ?? 'DEMAND', dto, user.id);
  }
}

/** "Sinalizar via e-mail": the executor's demand as a preview or as an Outlook draft. Admin only. */
@ApiTags('email-signal')
@ApiBearerAuth()
@RequireAdmin()
@Controller('email-signal')
export class EmailSignalController {
  constructor(
    private readonly signal: EmailSignalService,
    private readonly clientReport: ClientReportService,
  ) {}

  @Get('preview')
  preview(@Query() q: SignalQuery) {
    return this.signal.preview(q);
  }

  @Get('eml')
  async eml(@Query() q: SignalQuery, @Res() res: Response) {
    sendEml(res, await this.signal.eml(q));
  }

  /** "Reporte diário": the documents sent to the client on one day, as a draft to the client. */
  @Get('client-report/preview')
  clientReportPreview(@Query() q: ClientReportQuery) {
    return this.clientReport.preview(q);
  }

  @Get('client-report/eml')
  async clientReportEml(@Query() q: ClientReportQuery, @Res() res: Response) {
    sendEml(res, await this.clientReport.eml(q));
  }
}

function sendEml(res: Response, { fileName, content }: { fileName: string; content: string }) {
  res.setHeader('Content-Type', 'message/rfc822');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(content);
}
