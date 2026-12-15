import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/** The file could not be turned into a PDF (corrupt, no report sheet, ...). */
export class FileUnreadableError extends Error {
  constructor(message = 'File could not be read') {
    super(message);
    this.name = 'FileUnreadableError';
  }
}

/** Case-insensitive, trimmed; a trailing `*` in the pattern means prefix. Mirrored in convert_report.py. */
export function matchesSheet(sheetName: string, patterns: string[]): boolean {
  const name = sheetName.trim().toLowerCase();
  return patterns.some((raw) => {
    const p = raw.trim().toLowerCase();
    return p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : name === p;
  });
}

export interface ReportConverter {
  /**
   * `sheets` empty: the visible sheets are exported as they are; else only the ones that match.
   * `timeoutMs`: less time than the converter's own limit.
   */
  toPdf(xlsx: Buffer, sheets: string[], timeoutMs?: number): Promise<Buffer>;
}

const MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n' +
    'trailer<</Root 1 0 R>>\n%%EOF\n',
);

export class FakeConverter implements ReportConverter {
  toPdf(_xlsx: Buffer, _sheets: string[]): Promise<Buffer> {
    return Promise.resolve(Buffer.from(MINIMAL_PDF));
  }
}

/** convert_report.py exit code: no uno module / soffice missing or not reachable. */
export const ENVIRONMENT_FAILURE = 4;
export const CONVERSION_TIMEOUT_MS = 5 * 60 * 1000;

/** Runs api/worker-tools/convert_report.py (python3 + UNO + soffice) in a temp dir per call. */
export class LibreOfficeConverter implements ReportConverter {
  constructor(
    private readonly python = process.env.REPORT_CONVERTER_PYTHON || 'python3',
    private readonly script = join(__dirname, '..', '..', 'worker-tools', 'convert_report.py'),
    private readonly timeoutMs = CONVERSION_TIMEOUT_MS,
  ) {}

  async toPdf(xlsx: Buffer, sheets: string[], timeoutMs = this.timeoutMs): Promise<Buffer> {
    const dir = await fs.mkdtemp(join(tmpdir(), 'rollup-convert-'));
    try {
      const input = join(dir, 'input.xlsx');
      const output = join(dir, 'output.pdf');
      await fs.writeFile(input, xlsx);
      const code = await this.run([this.script, input, output, JSON.stringify(sheets)], timeoutMs);
      if (code === ENVIRONMENT_FAILURE)
        throw new Error('Report converter environment failure (python uno / soffice)');
      if (code !== 0) throw new FileUnreadableError(`Conversion exited with code ${code}`);
      return await fs.readFile(output).catch(() => {
        throw new FileUnreadableError('Conversion produced no PDF');
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** Resolves with the exit code; rejects on ENOENT (infrastructure) or timeout. */
  private run(args: string[], timeoutMs: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.python, args, {
        stdio: 'ignore',
        detached: process.platform !== 'win32',
      });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child.pid);
      }, timeoutMs);
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (process.platform !== 'win32') killTree(child.pid); // leftover soffice.bin, if any
        if (timedOut) reject(new FileUnreadableError('Conversion timed out'));
        else resolve(code ?? 1);
      });
    });
  }
}

function killTree(pid: number | undefined) {
  if (!pid) return;
  try {
    if (process.platform === 'win32')
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}
