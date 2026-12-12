import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { EmailSignalController, EmailTemplatesController } from './email-signal.controller';
import { EmailSignalService } from './email-signal.service';
import { EmailTemplatesService } from './email-templates.service';
import { ProjectEmailTemplate } from './entities/project-email-template.entity';

/** Controle de e-mail (superadmin) and "Sinalizar via e-mail" (admin), decision I109. */
@Module({
  imports: [TypeOrmModule.forFeature([ProjectEmailTemplate])],
  controllers: [EmailTemplatesController, EmailSignalController],
  providers: [EmailTemplatesService, EmailSignalService],
})
export class EmailSignalModule {}
