import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { StoredFile } from './entities/stored-file.entity';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { LocalStorageController } from './local-storage.controller';
import { storageProvider } from './storage/storage.provider';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([StoredFile])],
  controllers: [FilesController, LocalStorageController],
  providers: [storageProvider, FilesService],
  exports: [FilesService],
})
export class FilesModule {}
