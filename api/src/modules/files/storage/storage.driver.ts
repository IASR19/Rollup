export interface UploadedPart {
  partNumber: number;
  etag: string;
  size?: number;
}

/**
 * Object storage used by the browser through presigned URLs (multipart for big files).
 * Implementations: S3-compatible (Cloudflare R2 in production, MinIO in development) and a local
 * disk driver for development/tests without Docker.
 */
export interface StorageDriver {
  readonly name: 's3' | 'local';
  createMultipart(key: string, contentType: string): Promise<string>;
  presignPart(key: string, uploadId: string, partNumber: number): Promise<string>;
  listParts(key: string, uploadId: string): Promise<UploadedPart[]>;
  completeMultipart(key: string, uploadId: string, parts: UploadedPart[]): Promise<void>;
  abortMultipart(key: string, uploadId: string): Promise<void>;
  /** Object size in bytes, or null when it does not exist. */
  head(key: string): Promise<number | null>;
  /** Whole object in memory (analysis worker only). Throws when it does not exist. */
  getObject(key: string): Promise<Buffer>;
  presignDownload(
    key: string,
    fileName: string,
    contentType: string,
    expiresSeconds: number,
  ): Promise<string>;
}

export const STORAGE_DRIVER = Symbol('STORAGE_DRIVER');

/** Download / part URLs live this long. */
export const DOWNLOAD_URL_SECONDS = 300;
export const PART_URL_SECONDS = 3600;
