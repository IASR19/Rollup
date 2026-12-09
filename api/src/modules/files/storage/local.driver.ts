import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { createReadStream, createWriteStream, promises as fs } from 'fs';
import { dirname, join, resolve, sep } from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

import { PART_URL_SECONDS, StorageDriver, UploadedPart } from './storage.driver';

export interface LocalToken {
  op: 'part' | 'get';
  key: string;
  uploadId?: string;
  part?: number;
  name?: string;
  type?: string;
  exp: number;
}

/**
 * Development/test storage on the local disk. Presigned URLs point back to this API
 * (`/api/storage/local/...`) and carry an HMAC token instead of S3 signatures.
 * Never used in production (Vercel functions have no persistent disk).
 */
export class LocalStorageDriver implements StorageDriver {
  readonly name = 'local' as const;

  constructor(
    private readonly root: string,
    private readonly secret: string,
    private readonly prefix: string,
  ) {}

  private sign(token: LocalToken) {
    const body = Buffer.from(JSON.stringify(token)).toString('base64url');
    const mac = createHmac('sha256', this.secret).update(body).digest('base64url');
    return `${body}.${mac}`;
  }

  verify(raw: string): LocalToken | null {
    const [body, mac] = raw.split('.');
    if (!body || !mac) return null;
    const expected = createHmac('sha256', this.secret).update(body).digest('base64url');
    if (expected.length !== mac.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(mac)))
      return null;
    const token = JSON.parse(Buffer.from(body, 'base64url').toString()) as LocalToken;
    return token.exp > Date.now() ? token : null;
  }

  /** Resolves a key inside the root (refuses path traversal). */
  path(key: string) {
    const full = resolve(this.root, 'objects', key);
    if (!full.startsWith(resolve(this.root, 'objects') + sep)) throw new Error('Invalid key');
    return full;
  }

  private partsDir(uploadId: string) {
    if (!/^[a-f0-9-]{36}$/.test(uploadId)) throw new Error('Invalid upload id');
    return join(this.root, 'multipart', uploadId);
  }

  async createMultipart() {
    const id = randomUUID();
    await fs.mkdir(this.partsDir(id), { recursive: true });
    return id;
  }

  presignPart(key: string, uploadId: string, partNumber: number) {
    const t = this.sign({
      op: 'part',
      key,
      uploadId,
      part: partNumber,
      exp: Date.now() + PART_URL_SECONDS * 1000,
    });
    return Promise.resolve(`${this.prefix}/storage/local/part?t=${t}`);
  }

  /** Stores one part from the request stream; returns its ETag (md5, like S3). */
  async writePart(uploadId: string, partNumber: number, body: Readable) {
    const dir = this.partsDir(uploadId);
    await fs.mkdir(dir, { recursive: true });
    const hash = createHash('md5');
    const target = join(dir, String(partNumber).padStart(5, '0'));
    body.on('data', (chunk: Buffer) => hash.update(chunk));
    await pipeline(body, createWriteStream(target));
    return `"${hash.digest('hex')}"`;
  }

  async listParts(_key: string, uploadId: string): Promise<UploadedPart[]> {
    const dir = this.partsDir(uploadId);
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    const parts: UploadedPart[] = [];
    for (const name of names.sort()) {
      const data = await fs.readFile(join(dir, name));
      parts.push({
        partNumber: Number(name),
        etag: `"${createHash('md5').update(data).digest('hex')}"`,
        size: data.length,
      });
    }
    return parts;
  }

  async completeMultipart(key: string, uploadId: string, parts: UploadedPart[]) {
    const dir = this.partsDir(uploadId);
    const stored = new Map(
      (await this.listParts(key, uploadId)).map((p) => [p.partNumber, p.etag]),
    );
    for (const p of parts)
      if (stored.get(p.partNumber) !== p.etag)
        throw new Error(`Part ${p.partNumber} missing or different`);
    const target = this.path(key);
    await fs.mkdir(dirname(target), { recursive: true });
    await fs.writeFile(target, Buffer.alloc(0));
    // Dev only: parts are at most a few MB each, appending them one by one is fine.
    for (const p of [...parts].sort((a, b) => a.partNumber - b.partNumber))
      await fs.appendFile(
        target,
        await fs.readFile(join(dir, String(p.partNumber).padStart(5, '0'))),
      );
    await fs.rm(dir, { recursive: true, force: true });
  }

  async abortMultipart(_key: string, uploadId: string) {
    await fs.rm(this.partsDir(uploadId), { recursive: true, force: true });
  }

  openRead(key: string) {
    return createReadStream(this.path(key));
  }

  getObject(key: string) {
    return fs.readFile(this.path(key));
  }

  async head(key: string) {
    try {
      return (await fs.stat(this.path(key))).size;
    } catch {
      return null;
    }
  }

  presignDownload(key: string, fileName: string, contentType: string, expiresSeconds: number) {
    const t = this.sign({
      op: 'get',
      key,
      name: fileName,
      type: contentType,
      exp: Date.now() + expiresSeconds * 1000,
    });
    return Promise.resolve(`${this.prefix}/storage/local/object?t=${t}`);
  }
}
