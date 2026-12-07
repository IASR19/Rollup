import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ActivitiesModule } from '../activities/activities.module';
import { Site } from './entities/site.entity';
import { SiteImportService } from './site-import.service';
import { SitesController } from './sites.controller';
import { SitesService } from './sites.service';

@Module({
  imports: [TypeOrmModule.forFeature([Site]), ActivitiesModule],
  controllers: [SitesController],
  providers: [SitesService, SiteImportService],
  exports: [SitesService, SiteImportService],
})
export class SitesModule {}
