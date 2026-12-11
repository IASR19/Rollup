import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuxDocsController } from './aux-docs.controller';
import { AuxDocsService } from './aux-docs.service';
import { AuxFolder } from './entities/aux-folder.entity';

@Module({
  imports: [TypeOrmModule.forFeature([AuxFolder])],
  controllers: [AuxDocsController],
  providers: [AuxDocsService],
})
export class AuxDocsModule {}
