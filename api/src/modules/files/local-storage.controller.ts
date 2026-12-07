import { Controller, Get, HttpStatus, Inject, Put, Query, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { AppException } from '../../common/exceptions';
import { Public } from '../auth/decorators/public.decorator';
import { LocalStorageDriver } from './storage/local.driver';
import { contentDisposition } from './storage/s3.driver';
import { STORAGE_DRIVER, StorageDriver } from './storage/storage.driver';

/**
 * Stand-in for the bucket when STORAGE_DRIVER=local (development and tests only): receives part
 * uploads and serves downloads. Access is granted by the HMAC token of the "presigned" URL.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('storage/local')
export class LocalStorageController {
  constructor(@Inject(STORAGE_DRIVER) private readonly storage: StorageDriver) {}

  private driver() {
    if (!(this.storage instanceof LocalStorageDriver))
      throw new AppException(
        HttpStatus.NOT_FOUND,
        CommonErrorCodes.RESOURCE_NOT_FOUND,
        'Recurso não encontrado.',
      );
    return this.storage;
  }

  private denied(): never {
    throw new AppException(
      HttpStatus.FORBIDDEN,
      CommonErrorCodes.FORBIDDEN,
      'Link inválido ou expirado.',
    );
  }

  @Put('part')
  async part(@Query('t') t: string, @Req() req: Request, @Res() res: Response) {
    const driver = this.driver();
    const token = typeof t === 'string' ? driver.verify(t) : null;
    if (!token || token.op !== 'part' || !token.uploadId || !token.part) this.denied();
    const etag = await driver.writePart(token.uploadId, token.part, req);
    res.setHeader('ETag', etag);
    res.status(200).end();
  }

  @Get('object')
  object(@Query('t') t: string, @Res() res: Response) {
    const driver = this.driver();
    const token = typeof t === 'string' ? driver.verify(t) : null;
    if (!token || token.op !== 'get') this.denied();
    res.setHeader('Content-Type', token.type ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', contentDisposition(token.name ?? 'arquivo'));
    res.setHeader('Cache-Control', 'private, no-store');
    const stream = driver.openRead(token.key);
    stream.on('error', () => {
      if (!res.headersSent) res.status(404).end();
      else res.destroy();
    });
    stream.pipe(res);
  }
}
