import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ClientReportService } from './client-report.service';
import { EmailSignalController, EmailTemplatesController } from './email-signal.controller';
import { EmailSignalService } from './email-signal.service';
import { EmailTemplatesService } from './email-templates.service';
import { ProjectEmailTemplate } from './entities/project-email-template.entity';

/**
 * Controle de e-mail (superadmin), "Sinalizar via e-mail" (admin), decision I109, and the client's
 * "Reporte diário" (admin), decision I114.
 */
@Module({
  imports: [TypeOrmModule.forFeature([ProjectEmailTemplate])],
  controllers: [EmailTemplatesController, EmailSignalController],
  providers: [EmailTemplatesService, EmailSignalService, ClientReportService],
})
export class EmailSignalModule {}
