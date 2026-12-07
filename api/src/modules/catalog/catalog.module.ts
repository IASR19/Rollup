import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { AppSetting, DeliverableType, Holiday, Scope } from './entities/catalog.entities';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Scope, DeliverableType, Holiday, AppSetting])],
  controllers: [CatalogController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
