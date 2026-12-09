import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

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
  providers: [storageProvider, FilesService],
  // The storage driver is also used by the analysis service (downloads the analysed files).
  exports: [FilesService, STORAGE_DRIVER],
})
export class FilesModule {}
