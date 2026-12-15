import { crc32 } from 'zlib';

import type { ReviewAttachment } from './ai-client';
import {
  ATTACHMENT_LIMITS,
  AttachmentSource,
  imageSize,
  roomLeft,
  selectAttachments,
  selectAttachmentsLazy,
} from './attachments';

/** PNG signature + IHDR with the given size (enough for the header reader and the type sniff). */
function png(width: number, height: number, pad = 0): Buffer {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8);
  head.write('IHDR', 12, 'ascii');
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return Buffer.concat([head, Buffer.alloc(pad)]);
}

/** SOI + APP0 + SOF0 with the given size. */
function jpeg(width: number, height: number): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00]);
  const sof = Buffer.alloc(19);
  sof.writeUInt16BE(0xffc0, 0);
  sof.writeUInt16BE(17, 2);
  sof.writeUInt8(8, 4);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}

const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');

/** Minimal zip writer (stored entries, no compression). */
function zip(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12); // 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(e.data.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(e.data.length, 20);
    central.writeUInt32LE(e.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, e.data);
    centrals.push(central, name);
    offset += local.length + name.length + e.data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const names = (list: { name: string }[]) => list.map((a) => a.name);

describe('imageSize', () => {
  it('reads PNG and JPEG headers', () => {
    expect(imageSize(png(640, 480))).toEqual({ width: 640, height: 480 });
    expect(imageSize(jpeg(4000, 3000))).toEqual({ width: 4000, height: 3000 });
    expect(imageSize(Buffer.from('not an image'))).toBeNull();
  });
});

describe('selectAttachments', () => {
  it('keeps PDFs and JPG/JPEG/PNG images with their media type; ignores the rest', async () => {
    const out = await selectAttachments([
      { name: 'WL.pdf', data: PDF },
      { name: 'foto1.JPG', data: jpeg(800, 600) },
      { name: 'foto2.jpeg', data: jpeg(800, 600) },
      { name: 'croqui.png', data: png(800, 600) },
      { name: 'projeto.dwg', data: Buffer.from('x') },
      { name: 'visada.kmz', data: Buffer.from('x') },
      { name: 'notas.txt', data: Buffer.from('x') },
    ]);
    expect(out).toEqual([
      { name: 'WL.pdf', kind: 'pdf', mediaType: 'application/pdf', data: PDF },
      { name: 'foto1.JPG', kind: 'image', mediaType: 'image/jpeg', data: jpeg(800, 600) },
      { name: 'foto2.jpeg', kind: 'image', mediaType: 'image/jpeg', data: jpeg(800, 600) },
      { name: 'croqui.png', kind: 'image', mediaType: 'image/png', data: png(800, 600) },
    ]);
  });

  it('takes the media type from the bytes, and skips files that are not what they claim', async () => {
    const out = await selectAttachments([
      { name: 'na-verdade-png.jpg', data: png(100, 100) },
      { name: 'quebrado.png', data: Buffer.from('lixo') },
      { name: 'falso.pdf', data: Buffer.from('<html>') },
    ]);
    expect(out).toEqual([
      { name: 'na-verdade-png.jpg', kind: 'image', mediaType: 'image/png', data: png(100, 100) },
    ]);
  });

  it('keeps at most 10 PDFs', async () => {
    const files = Array.from({ length: 12 }, (_, i) => ({ name: `doc${i}.pdf`, data: PDF }));
    const out = await selectAttachments(files);
    expect(ATTACHMENT_LIMITS.maxPdfs).toBe(10);
    expect(names(out)).toEqual(files.slice(0, 10).map((f) => f.name));
  });

  it('skips files over 30 MB', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(30 * 1024 * 1024)]);
    const out = await selectAttachments([
      { name: 'grande.pdf', data: big },
      { name: 'pequeno.pdf', data: PDF },
    ]);
    expect(names(out)).toEqual(['pequeno.pdf']);
  });

  it('skips images over 8000 px', async () => {
    const out = await selectAttachments([
      { name: 'panorama.png', data: png(9000, 1000) },
      { name: 'ok.png', data: png(1000, 1000) },
    ]);
    expect(names(out)).toEqual(['ok.png']);
  });

  it('skips images whose size cannot be read', async () => {
    const noHeader = Buffer.concat([png(1, 1).subarray(0, 8), Buffer.from('XXXXXXXXXXXXXXXXXXXX')]);
    expect(imageSize(noHeader)).toBeNull();
    const out = await selectAttachments([
      { name: 'sem-cabecalho.png', data: noHeader },
      { name: 'ok.png', data: png(10, 10) },
    ]);
    expect(names(out)).toEqual(['ok.png']);
  });

  it('skips images over the API per-image limit (10 MB base64 = 7.5 MB raw), loose or zipped', async () => {
    const heavy = png(1000, 1000, 7_500_001);
    const justFits = png(1000, 1000, 7_500_000 - 33);
    expect(ATTACHMENT_LIMITS.maxImageBytes).toBe(7_500_000);
    const out = await selectAttachments([
      { name: 'pesada.png', data: heavy },
      { name: 'cabe.png', data: justFits },
      { name: 'fotos.zip', data: zip([{ name: 'pesada.png', data: heavy }]) },
    ]);
    expect(names(out)).toEqual(['cabe.png']);
  });

  it('opens zips for images only, named after the zip', async () => {
    const z = zip([
      { name: 'fotos/', data: Buffer.alloc(0) },
      { name: 'fotos/setor1.jpg', data: jpeg(1000, 750) },
      { name: 'fotos/setor2.PNG', data: png(1000, 750) },
      { name: 'fotos/relatorio.pdf', data: PDF },
      { name: 'fotos/leia.txt', data: Buffer.from('x') },
    ]);
    const out = await selectAttachments([
      { name: 'fotos.zip', data: z },
      { name: 'WL.pdf', data: PDF },
    ]);
    expect(out.map((a) => [a.name, a.kind, a.mediaType])).toEqual([
      ['WL.pdf', 'pdf', 'application/pdf'],
      ['fotos.zip/fotos/setor1.jpg', 'image', 'image/jpeg'],
      ['fotos.zip/fotos/setor2.PNG', 'image', 'image/png'],
    ]);
    expect(out[1].data.equals(jpeg(1000, 750))).toBe(true);
  });

  it('ignores a corrupt zip instead of failing', async () => {
    const out = await selectAttachments([
      { name: 'quebrado.zip', data: Buffer.from('PK nope') },
      { name: 'ok.png', data: png(10, 10) },
    ]);
    expect(names(out)).toEqual(['ok.png']);
  });

  it('loose images and zip images share the 40-image limit', async () => {
    const loose = Array.from({ length: 30 }, (_, i) => ({
      name: `solta${i}.png`,
      data: png(1000, 800),
    }));
    const z = zip(
      Array.from({ length: 20 }, (_, i) => ({ name: `z${i}.jpg`, data: jpeg(1000, 800) })),
    );
    const out = await selectAttachments([...loose, { name: 'fotos.zip', data: z }]);
    expect(ATTACHMENT_LIMITS.maxImages).toBe(40);
    expect(out).toHaveLength(40);
    expect(names(out).slice(28)).toEqual([
      'solta28.png',
      'solta29.png',
      ...Array.from({ length: 10 }, (_, i) => `fotos.zip/z${i}.jpg`),
    ]);
  });

  describe('more than 20 images (the API then limits every image to 3000 px)', () => {
    it('uses only images up to 3000 px when there are more than 20 of them', async () => {
      const files = [
        ...Array.from({ length: 5 }, (_, i) => ({
          name: `grande${i}.jpg`,
          data: jpeg(4000, 3000),
        })),
        ...Array.from({ length: 25 }, (_, i) => ({
          name: `media${i}.jpg`,
          data: jpeg(2000, 1500),
        })),
      ];
      const out = await selectAttachments(files);
      expect(names(out)).toEqual(Array.from({ length: 25 }, (_, i) => `media${i}.jpg`));
    });

    it('otherwise keeps the first 20 images of any size', async () => {
      const files = [
        ...Array.from({ length: 20 }, (_, i) => ({
          name: `grande${i}.jpg`,
          data: jpeg(4000, 3000),
        })),
        ...Array.from({ length: 10 }, (_, i) => ({
          name: `media${i}.jpg`,
          data: jpeg(2000, 1500),
        })),
      ];
      const out = await selectAttachments(files);
      expect(out).toHaveLength(20);
      expect(names(out)).toEqual(Array.from({ length: 20 }, (_, i) => `grande${i}.jpg`));
    });
  });
});

describe('roomLeft (material of the earlier steps)', () => {
  const own = (pdfs: number, images: number): ReviewAttachment[] => [
    ...Array.from({ length: pdfs }, (_, i) => ({
      name: `p${i}.pdf`,
      kind: 'pdf' as const,
      mediaType: 'application/pdf',
      data: PDF,
    })),
    ...Array.from({ length: images }, (_, i) => ({
      name: `i${i}.jpg`,
      kind: 'image' as const,
      mediaType: 'image/jpeg',
      data: jpeg(100, 100),
    })),
  ];

  it('only what the own files leave, images up to 20 in all', () => {
    expect(roomLeft(own(0, 0))).toEqual({ pdfs: 10, images: 20 });
    expect(roomLeft(own(8, 18))).toEqual({ pdfs: 2, images: 2 });
    expect(roomLeft(own(10, 25))).toEqual({ pdfs: 0, images: 0 });
  });

  it('stops downloading at the room given and keeps the step', async () => {
    const load = jest.fn(() => Promise.resolve(PDF));
    const photo = jest.fn(() => Promise.resolve(jpeg(4000, 3000)));
    const out = await selectAttachmentsLazy(
      [
        ...[1, 2, 3].map((i) => ({ name: `${i}.pdf`, step: 'Pré-Solução', load })),
        ...[1, 2, 3].map((i) => ({ name: `${i}.jpg`, step: 'Pré-Solução', load: photo })),
      ],
      { pdfs: 1, images: 2 },
    );
    expect(out.map((a) => [a.name, a.step])).toEqual([
      ['1.pdf', 'Pré-Solução'],
      ['1.jpg', 'Pré-Solução'],
      ['2.jpg', 'Pré-Solução'],
    ]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(photo).toHaveBeenCalledTimes(2);
  });
});

describe('selectAttachmentsLazy (downloads only what can still be picked)', () => {
  /** A source whose download is counted. */
  function source(name: string, data: Buffer, size: number = data.length) {
    const load = jest.fn(() => Promise.resolve(data));
    return { src: { name, size, load } satisfies AttachmentSource, load };
  }

  it('stops downloading PDFs once 10 are kept (a file that is not a PDF does not count)', async () => {
    const fake = source('falso.pdf', Buffer.from('<html>'));
    const pdfs = Array.from({ length: 12 }, (_, i) => source(`doc${i}.pdf`, PDF));
    const image = source('foto.png', png(10, 10));
    const out = await selectAttachmentsLazy([fake.src, ...pdfs.map((p) => p.src), image.src]);
    expect(fake.load).toHaveBeenCalledTimes(1);
    expect(pdfs.map((p) => p.load.mock.calls.length)).toEqual([...Array(10).fill(1), 0, 0]);
    // Images still come after the PDF limit.
    expect(image.load).toHaveBeenCalledTimes(1);
    expect(out.map((a) => a.name)).toEqual([
      ...pdfs.slice(0, 10).map((p) => p.src.name),
      'foto.png',
    ]);
  });

  it('stops downloading images and zips once the image picker is full', async () => {
    const images = Array.from({ length: 45 }, (_, i) => source(`foto${i}.png`, png(1000, 800)));
    const z = source('fotos.zip', zip([{ name: 'z.jpg', data: jpeg(1000, 800) }]));
    const pdf = source('depois.pdf', PDF);
    const out = await selectAttachmentsLazy([...images.map((i) => i.src), z.src, pdf.src]);
    expect(images.filter((i) => i.load.mock.calls.length > 0)).toHaveLength(
      ATTACHMENT_LIMITS.maxImages,
    );
    expect(images.slice(40).every((i) => i.load.mock.calls.length === 0)).toBe(true);
    expect(z.load).not.toHaveBeenCalled();
    expect(pdf.load).toHaveBeenCalledTimes(1);
    expect(out).toHaveLength(41);
  });

  it('never downloads a file whose stored size is over the limits', async () => {
    const big = source('grande.pdf', PDF, ATTACHMENT_LIMITS.maxBytes + 1);
    const bigImage = source('grande.jpg', jpeg(100, 100), ATTACHMENT_LIMITS.maxImageBytes + 1);
    const bigZip = source('grande.zip', Buffer.from('PK'), ATTACHMENT_LIMITS.maxBytes + 1);
    const out = await selectAttachmentsLazy([big.src, bigImage.src, bigZip.src]);
    expect(out).toEqual([]);
    expect(big.load).not.toHaveBeenCalled();
    expect(bigImage.load).not.toHaveBeenCalled();
    expect(bigZip.load).not.toHaveBeenCalled();
  });

  it('ignores other extensions without downloading them', async () => {
    const doc = source('memorial.docx', Buffer.from('x'));
    expect(await selectAttachmentsLazy([doc.src])).toEqual([]);
    expect(doc.load).not.toHaveBeenCalled();
  });
});
