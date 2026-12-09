import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';

import { LocalStorageDriver } from '../modules/files/storage/local.driver';
import {
  FakeConverter,
  FileUnreadableError,
  LibreOfficeConverter,
  matchesSheet,
} from './report-converter';

const DEFAULT = [
  'Capa',
  'SetUp',
  'Energia',
  'GABINETE*',
  'Tabela de Carregamento',
  'DIAGRAMA DE RF E BBU*',
];

describe('matchesSheet', () => {
  it('trailing * means prefix', () => {
    expect(matchesSheet('GABINETE T11', ['GABINETE*'])).toBe(true);
  });
  it('is case-insensitive', () => {
    expect(matchesSheet('gabinete t11', ['GABINETE*'])).toBe(true);
  });
  it('ignores sheets outside the list', () => {
    expect(matchesSheet('LPU HUAWEI', DEFAULT)).toBe(false);
    expect(matchesSheet('Database', DEFAULT)).toBe(false);
  });
  it('exact patterns match whole names only', () => {
    expect(matchesSheet('Capa', ['Capa'])).toBe(true);
    expect(matchesSheet('Capa 2', ['Capa'])).toBe(false);
  });
  it('trims names and patterns', () => {
    expect(matchesSheet('  capa ', [' Capa'])).toBe(true);
  });
});

describe('FakeConverter', () => {
  it('returns a PDF', async () => {
    const pdf = await new FakeConverter().toPdf(Buffer.from('x'), ['Capa']);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('LocalStorageDriver.getObject', () => {
  it('reads the stored bytes', async () => {
    const root = await fs.mkdtemp(join(tmpdir(), 'rollup-get-'));
    try {
      const driver = new LocalStorageDriver(root, 'secret', '/api');
      const id = await driver.createMultipart();
      await driver.writePart(id, 1, Readable.from([Buffer.from('hello')]));
      const parts = await driver.listParts('a/b.xlsx', id);
      await driver.completeMultipart('a/b.xlsx', id, parts);
      expect((await driver.getObject('a/b.xlsx')).toString()).toBe('hello');
      await expect(driver.getObject('a/missing.xlsx')).rejects.toThrow();
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('LibreOfficeConverter exit-code mapping', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'rollup-stub-'));
  });
  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  async function convertWithExit(code: number) {
    const script = join(dir, `exit${code}.js`);
    await fs.writeFile(script, `process.exit(${code});`);
    // The "python" is node itself running a stub that exits with the given code.
    return new LibreOfficeConverter(process.execPath, script, 20000).toPdf(Buffer.from('x'), [
      'Capa',
    ]);
  }

  it.each([1, 3])('exit %i -> FileUnreadableError', async (code) => {
    await expect(convertWithExit(code)).rejects.toBeInstanceOf(FileUnreadableError);
  });

  it('an empty sheet list is passed to the script as "[]"', async () => {
    const out = join(dir, 'args.json');
    const script = join(dir, 'args.js');
    await fs.writeFile(
      script,
      `const fs = require('fs'); fs.writeFileSync(${JSON.stringify(out)}, process.argv[4]);` +
        `fs.writeFileSync(process.argv[3], '%PDF-1.4');`,
    );
    const pdf = await new LibreOfficeConverter(process.execPath, script, 20000).toPdf(
      Buffer.from('x'),
      [],
    );
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(await fs.readFile(out, 'utf8')).toBe('[]');
  });

  it('exit 4 -> plain Error (infrastructure)', async () => {
    const err: unknown = await convertWithExit(4).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(FileUnreadableError);
  });

  it('missing python binary -> plain Error', async () => {
    const err: unknown = await new LibreOfficeConverter('no-such-python-xyz', 'x.py', 20000)
      .toPdf(Buffer.from('x'), ['Capa'])
      .catch((e: unknown) => e);
    expect((err as NodeJS.ErrnoException).code).toBe('ENOENT');
    expect(err).not.toBeInstanceOf(FileUnreadableError);
  });
});
