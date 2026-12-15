import type { Readable } from 'stream';
import { fromBufferPromise } from 'yauzl';

import type { ReviewAttachment } from './ai-client';

/**
 * Input package limits (builder's decision, Task 6). Images, per the Claude API's vision limits
 * (https://platform.claude.com/docs/en/build-with-claude/vision#request-limits): at most 10 MB per
 * image base64-encoded (= 7.5 MB of raw bytes), 8000 px per side, and every image of a request with
 * more than 20 images within 3000 px — so above 20 we only send images within 3000 px, rather than
 * having the whole analysis rejected.
 */
export const ATTACHMENT_LIMITS = {
  maxPdfs: 10,
  maxImages: 40,
  maxBytes: 30 * 1024 * 1024,
  /** 10 MB base64-encoded → 10,000,000 × 3/4 raw bytes (decimal MB: the stricter reading). */
  maxImageBytes: 7_500_000,
  maxEdge: 8000,
  manyImages: 20,
  manyImagesMaxEdge: 3000,
} as const;

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png']);

function extension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function isPdf(data: Buffer): boolean {
  return data.subarray(0, 1024).includes('%PDF-');
}

/** Media type from the bytes (an extension that lies would make the API reject the request). */
export function imageType(data: Buffer): 'image/png' | 'image/jpeg' | null {
  if (
    data.length >= 8 &&
    data.readUInt32BE(0) === 0x89504e47 &&
    data.readUInt32BE(4) === 0x0d0a1a0a
  ) {
    return 'image/png';
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
    return 'image/jpeg';
  return null;
}

/** Width/height from a PNG (IHDR) or JPEG (SOFn) header; null when it cannot be read. */
export function imageSize(data: Buffer): { width: number; height: number } | null {
  const type = imageType(data);
  if (type === 'image/png') {
    if (data.length < 24 || data.toString('ascii', 12, 16) !== 'IHDR') return null;
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  if (type === 'image/jpeg') {
    let i = 2;
    while (i + 9 <= data.length) {
      if (data[i] !== 0xff) return null;
      const marker = data[i + 1];
      if (marker === 0xff) {
        i += 1; // fill byte
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        i += 2; // markers without a length
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) return null; // end / scan data before any frame
      const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isFrame) return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
      i += 2 + data.readUInt16BE(i + 2);
    }
  }
  return null;
}

/**
 * Picks images in input order. Keeps the first 20 candidates of any size and, apart, the first 40
 * within 3000 px; in the end sends the latter when there are more than 20 of them, else the former.
 */
class ImagePicker {
  private readonly anySize: ReviewAttachment[] = [];
  private readonly small: ReviewAttachment[] = [];
  private readonly maxAnySize: number;

  constructor(private readonly max: number) {
    this.maxAnySize = Math.min(max, ATTACHMENT_LIMITS.manyImages);
  }

  get full(): boolean {
    if (this.small.length >= this.max) return true;
    // Within 20 images any size goes, so there is no larger set of small ones to look for.
    return this.max <= ATTACHMENT_LIMITS.manyImages && this.anySize.length >= this.max;
  }

  offer(name: string, data: Buffer, step?: string): void {
    if (this.full || data.length > ATTACHMENT_LIMITS.maxImageBytes) return;
    const mediaType = imageType(data);
    if (!mediaType) return;
    const size = imageSize(data);
    if (!size) return; // cannot tell whether the API would accept it
    const edge = Math.max(size.width, size.height);
    if (edge > ATTACHMENT_LIMITS.maxEdge) return;
    const image: ReviewAttachment = { name, kind: 'image', mediaType, data, step };
    if (this.anySize.length < this.maxAnySize) this.anySize.push(image);
    if (edge <= ATTACHMENT_LIMITS.manyImagesMaxEdge) this.small.push(image);
  }

  result(): ReviewAttachment[] {
    return this.small.length > ATTACHMENT_LIMITS.manyImages ? this.small : this.anySize;
  }
}

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** Images inside a zip (anything else is ignored). A corrupt zip or entry is skipped, not fatal. */
async function offerZipImages(
  zipName: string,
  data: Buffer,
  picker: ImagePicker,
  step?: string,
): Promise<void> {
  let zip: Awaited<ReturnType<typeof fromBufferPromise>>;
  try {
    zip = await fromBufferPromise(data, { lazyEntries: true, validateEntrySizes: true });
  } catch {
    return;
  }
  try {
    for await (const entry of zip.eachEntry()) {
      if (picker.full) break;
      if (entry.fileName.endsWith('/') || !IMAGE_EXTENSIONS.has(extension(entry.fileName)))
        continue;
      if (entry.uncompressedSize > ATTACHMENT_LIMITS.maxImageBytes || entry.isEncrypted()) continue;
      let bytes: Buffer;
      try {
        bytes = await readAll(await zip.openReadStreamPromise(entry));
      } catch {
        continue;
      }
      picker.offer(`${zipName}/${entry.fileName}`, bytes, step);
    }
  } catch {
    // Broken central directory midway: keep what was already read.
  } finally {
    zip.close();
  }
}

/** An input package file not downloaded yet: `load` is only called when the file can still count. */
export interface AttachmentSource {
  name: string;
  /** Stored size in bytes: a file over a limit is skipped without being downloaded. */
  size?: number;
  /** Earlier step of the site it comes from; absent for the task's own input package. */
  step?: string;
  load: () => Promise<Buffer>;
}

/**
 * The site's input package files (already filtered to what the task can see) → what goes to the
 * AI: up to 10 PDFs and up to 40 JPG/JPEG/PNG images (zips opened for images only, same total),
 * files over 30 MB skipped, and images over 7.5 MB, over 8000 px or of unreadable size skipped.
 * PDFs first, then images, each in input order.
 *
 * Files are downloaded one at a time, and only while they can still be picked: no download for a
 * file over the size limits, for a PDF once 10 are kept, nor for an image/zip once the image
 * picker is full. What is kept in memory is therefore bounded by the limits, whatever the package.
 */
export async function selectAttachmentsLazy(
  files: AttachmentSource[],
  room: { pdfs: number; images: number } = {
    pdfs: ATTACHMENT_LIMITS.maxPdfs,
    images: ATTACHMENT_LIMITS.maxImages,
  },
): Promise<ReviewAttachment[]> {
  const pdfs: ReviewAttachment[] = [];
  const images = new ImagePicker(room.images);
  const tooBig = (size: number | undefined, max: number) => size !== undefined && size > max;
  for (const file of files) {
    if (tooBig(file.size, ATTACHMENT_LIMITS.maxBytes)) continue;
    const ext = extension(file.name);
    if (ext === 'pdf') {
      if (pdfs.length >= room.pdfs) continue;
      const data = await file.load();
      if (data.length > ATTACHMENT_LIMITS.maxBytes || !isPdf(data)) continue;
      pdfs.push({
        name: file.name,
        kind: 'pdf',
        mediaType: 'application/pdf',
        data,
        step: file.step,
      });
    } else if (IMAGE_EXTENSIONS.has(ext)) {
      // The picker would refuse it anyway (full, or over the per-image limit).
      if (images.full || tooBig(file.size, ATTACHMENT_LIMITS.maxImageBytes)) continue;
      const data = await file.load();
      if (data.length > ATTACHMENT_LIMITS.maxBytes) continue;
      images.offer(file.name, data, file.step);
    } else if (ext === 'zip') {
      if (images.full) continue;
      const data = await file.load();
      if (data.length > ATTACHMENT_LIMITS.maxBytes) continue;
      await offerZipImages(file.name, data, images, file.step);
    }
  }
  return [...pdfs, ...images.result()];
}

/**
 * What the material of the earlier steps may still use: the task's own files never lose their place
 * to it. Images only up to 20 in all, because above that the own ones over 3000 px would be dropped.
 */
export function roomLeft(own: ReviewAttachment[]): { pdfs: number; images: number } {
  const count = (kind: ReviewAttachment['kind']) => own.filter((a) => a.kind === kind).length;
  return {
    pdfs: Math.max(0, ATTACHMENT_LIMITS.maxPdfs - count('pdf')),
    images: Math.max(0, ATTACHMENT_LIMITS.manyImages - count('image')),
  };
}

/** `selectAttachmentsLazy` over files already in memory. */
export function selectAttachments(
  files: { name: string; data: Buffer }[],
): Promise<ReviewAttachment[]> {
  return selectAttachmentsLazy(
    files.map((f) => ({ name: f.name, size: f.data.length, load: () => Promise.resolve(f.data) })),
  );
}
