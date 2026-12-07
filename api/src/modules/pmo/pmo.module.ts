import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ProjectsModule } from '../projects/projects.module';
import { SitesModule } from '../sites/sites.module';
import { PmoImport, PmoSite, PmoSiteLink } from './entities/pmo.entities';
import { PmoController } from './pmo.controller';
import { PmoService } from './pmo.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([PmoImport, PmoSite, PmoSiteLink]),
    SitesModule,
    ProjectsModule,
  ],
  controllers: [PmoController],
  providers: [PmoService],
})
export class PmoModule {}
