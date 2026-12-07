import { Logger, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolve } from 'path';

import { LocalStorageDriver } from './local.driver';
import { S3StorageDriver } from './s3.driver';
import { STORAGE_DRIVER, StorageDriver } from './storage.driver';

/**
 * STORAGE_DRIVER=s3 (Cloudflare R2 in production, MinIO in development) or local (disk; dev/tests).
 * Refuses the local driver in production: Vercel functions have no persistent disk.
 */
export const storageProvider: Provider = {
  provide: STORAGE_DRIVER,
  inject: [ConfigService],
  useFactory: (config: ConfigService): StorageDriver => {
    const get = (key: string) => config.get<string>(key) || undefined;
    const driver = get('STORAGE_DRIVER') ?? 'local';
    const production = get('NODE_ENV') === 'production' || Boolean(process.env.VERCEL);
    if (driver === 's3') {
      const required = ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];
      const missing = required.filter((k) => !get(k));
      if (missing.length) throw new Error(`STORAGE_DRIVER=s3 requires ${missing.join(', ')}`);
      return new S3StorageDriver({
        endpoint: get('S3_ENDPOINT'),
        region: get('S3_REGION') ?? 'auto',
        bucket: get('S3_BUCKET')!,
        accessKeyId: get('S3_ACCESS_KEY_ID')!,
        secretAccessKey: get('S3_SECRET_ACCESS_KEY')!,
        forcePathStyle: get('S3_FORCE_PATH_STYLE') === 'true',
      });
    }
    if (driver !== 'local') throw new Error(`Unknown STORAGE_DRIVER "${driver}" (use s3 or local)`);
    if (production)
      throw new Error(
        'STORAGE_DRIVER=local is not allowed in production; configure s3 (Cloudflare R2).',
      );
    const secret = get('JWT_SECRET');
    if (!secret) throw new Error('JWT_SECRET is required to sign local storage URLs');
    const root = resolve(get('LOCAL_STORAGE_DIR') ?? 'storage');
    new Logger('Storage').log(`local file storage at ${root} (development only)`);
    return new LocalStorageDriver(
      root,
      `${secret}:local-storage`,
      `/${get('API_PREFIX') ?? 'api'}`,
    );
  },
};
