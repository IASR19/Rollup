import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { PipelineSyncService } from '../projects/pipeline-sync.service';
import { StoredFile } from './entities/stored-file.entity';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { LocalStorageController } from './local-storage.controller';
import { STORAGE_DRIVER } from './storage/storage.driver';
import { storageProvider } from './storage/storage.provider';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([StoredFile])],
  controllers: [FilesController, LocalStorageController],
  // PipelineSyncService (stateless): an input-package upload marks the site package as ready.
  providers: [storageProvider, FilesService, PipelineSyncService],
  // The storage driver is also used by the analysis service (downloads the analysed files).
  exports: [FilesService, STORAGE_DRIVER],
})
export class FilesModule {}
