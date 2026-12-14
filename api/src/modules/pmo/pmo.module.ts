import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ProjectsModule } from '../projects/projects.module';
import { SitesModule } from '../sites/sites.module';
import { PmoImport, PmoSite, PmoSiteLink, PmoSiteNote } from './entities/pmo.entities';
import { PmoController } from './pmo.controller';
import { PmoService } from './pmo.service';
import { PmoWorkService } from './pmo-work.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([PmoImport, PmoSite, PmoSiteLink, PmoSiteNote]),
    SitesModule,
    ProjectsModule,
  ],
  controllers: [PmoController],
  providers: [PmoService, PmoWorkService],
})
export class PmoModule {}
