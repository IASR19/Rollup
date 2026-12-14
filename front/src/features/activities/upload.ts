import { api, ApiError } from '@/shared/api/client';

import type { FileItem } from './types';

/**
 * Resumable upload straight to the bucket (multipart + presigned part URLs). The API never
 * receives the bytes. An interrupted upload of the same file to the same target resumes from the
 * parts already stored (the upload id is remembered in localStorage).
 */

export type UploadTarget =
  | { purpose: 'SUBMISSION'; activityId: string }
  | { purpose: 'REVIEW_ATTACHMENT'; activityId: string }
  /** Huawei premises PDF of the project (admin only; AI pre-review input). */
  | { purpose: 'PREMISES'; projectId: string }
  /** A file of a Rollup Bot question (only its sender sees it). */
  | { purpose: 'CHAT_ATTACHMENT'; projectId: string }
  /** Docs auxiliares of the project (admin only): the folder, or null for the project's root. */
  | { purpose: 'AUX_DOC'; projectId: string; folderId: string | null }
  /** File of a note in the "Fazer?" history of the Painel PMO (admin only; tied when the note is saved). */
  | { purpose: 'PMO_NOTE' }
  /** Input package: optional attachment field and restriction to one task of the site. */
  | { purpose: 'INPUT_PACKAGE'; siteId: string; fieldId?: string | null; activityId?: string | null };

export interface UploadProgress {
  loaded: number;
  total: number;
}

interface StoredPart {
  partNumber: number;
  etag: string;
  size?: number;
}

const CONCURRENCY = 3;
const URL_BATCH = 20;
const RETRIES = 3;

function targetKey(t: UploadTarget) {
  if (t.purpose === 'INPUT_PACKAGE') return `s:${t.siteId}:${t.activityId ?? '-'}:${t.fieldId ?? '-'}`;
  if (t.purpose === 'PREMISES') return `p:${t.projectId}`;
  if (t.purpose === 'CHAT_ATTACHMENT') return `c:${t.projectId}`;
  if (t.purpose === 'AUX_DOC') return `x:${t.projectId}:${t.folderId ?? '-'}`;
  if (t.purpose === 'PMO_NOTE') return 'n';
  return `${t.purpose === 'SUBMISSION' ? 'a' : 'r'}:${t.activityId}`;
}

/** Key identifying "this file to this target" across page reloads. */
export function resumeKey(target: UploadTarget, file: Pick<File, 'name' | 'size' | 'lastModified'>) {
  return `rollup.upload.${targetKey(target)}.${file.name}.${file.size}.${file.lastModified}`;
}

/** Part numbers still missing, given the parts already stored and the expected part sizes. */
export function missingParts(partCount: number, partSize: number, fileSize: number, stored: StoredPart[]) {
  const ok = new Set(
    stored
      .filter((p) => {
        const expected = p.partNumber === partCount ? fileSize - partSize * (partCount - 1) : partSize;
        return p.size === undefined || p.size === expected;
      })
      .map((p) => p.partNumber),
  );
  const missing: number[] = [];
  for (let n = 1; n <= partCount; n++) if (!ok.has(n)) missing.push(n);
  return missing;
}

function putPart(url: string, body: Blob, signal: AbortSignal | undefined, onProgress: (loaded: number) => void) {
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      const etag = xhr.getResponseHeader('ETag');
      if (xhr.status >= 200 && xhr.status < 300 && etag) resolve(etag);
      else reject(new Error(xhr.status >= 200 && xhr.status < 300 ? 'ETag ausente (CORS do bucket deve expor ETag)' : `HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('network'));
    xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

export async function uploadFile(
  file: File,
  target: UploadTarget,
  opts: { note?: string; signal?: AbortSignal; onProgress?: (p: UploadProgress) => void } = {},
): Promise<FileItem> {
  const key = resumeKey(target, file);
  let fileId = localStorage.getItem(key);
  let partSize = 0;
  let partCount = 0;
  let stored: StoredPart[] = [];

  if (fileId) {
    try {
      const resume = await api.get<{ partSize: number; partCount: number; parts: StoredPart[] }>(`/files/${fileId}/parts`);
      partSize = resume.partSize;
      partCount = resume.partCount;
      stored = resume.parts;
    } catch {
      localStorage.removeItem(key);
      fileId = null;
    }
  }
  if (!fileId) {
    const started = await api.post<{ fileId: string; partSize: number; partCount: number }>('/files/uploads', {
      ...target,
      fileName: file.name,
      size: file.size,
      contentType: file.type || undefined,
      note: opts.note || undefined,
    });
    fileId = started.fileId;
    partSize = started.partSize;
    partCount = started.partCount;
    localStorage.setItem(key, fileId);
  }

  const missing = missingParts(partCount, partSize, file.size, stored);
  const done = new Map<number, string>(stored.filter((p) => !missing.includes(p.partNumber)).map((p) => [p.partNumber, p.etag]));
  const inFlight = new Map<number, number>();
  const baseLoaded = () => [...done.keys()].reduce((sum, n) => sum + Math.min(partSize, file.size - partSize * (n - 1)), 0);
  const report = () => opts.onProgress?.({ loaded: baseLoaded() + [...inFlight.values()].reduce((a, b) => a + b, 0), total: file.size });
  report();

  const queue = [...missing];
  const urls = new Map<number, string>();
  const urlFor = async (n: number) => {
    if (!urls.has(n)) {
      const batch = [n, ...queue.filter((q) => !urls.has(q)).slice(0, URL_BATCH - 1)];
      const res = await api.post<{ parts: { partNumber: number; url: string }[] }>(`/files/${fileId}/parts`, { partNumbers: batch });
      for (const p of res.parts) urls.set(p.partNumber, p.url);
    }
    return urls.get(n)!;
  };

  const worker = async () => {
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
      const blob = file.slice(partSize * (n - 1), Math.min(file.size, partSize * n));
      for (let attempt = 1; ; attempt++) {
        try {
          const etag = await putPart(await urlFor(n), blob, opts.signal, (loaded) => {
            inFlight.set(n, loaded);
            report();
          });
          inFlight.delete(n);
          done.set(n, etag);
          report();
          break;
        } catch (error) {
          inFlight.delete(n);
          if ((error as Error).name === 'AbortError' || attempt >= RETRIES) throw error;
          urls.delete(n); // the URL may have expired: sign again
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(missing.length, 1)) }, worker));

  try {
    const result = await api.post<FileItem>(`/files/${fileId}/complete`, {
      parts: [...done.entries()].sort((a, b) => a[0] - b[0]).map(([partNumber, etag]) => ({ partNumber, etag })),
    });
    localStorage.removeItem(key);
    return result;
  } catch (error) {
    // The activity changed meanwhile (revision/state): this upload can never complete.
    if (error instanceof ApiError && error.errorCode === 'STALE_STATE') {
      localStorage.removeItem(key);
      await api.delete(`/files/${fileId}/upload`).catch(() => undefined);
    }
    throw error;
  }
}

/** Signed link (5 min) for one file. */
export function fileLink(fileId: string) {
  return api.get<{ url: string; name: string }>(`/files/${fileId}/download`);
}

export async function downloadOne(fileId: string) {
  const { url, name } = await fileLink(fileId);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** One file of a zip: `name` may hold folders ("Templates/modelo.docx"). */
export interface ZipEntry {
  id: string;
  name: string;
  uploadedAt?: string | null;
}

/** "Baixar tudo": the zip is built in the browser from the signed links (client-zip, streaming). */
export async function downloadZip(files: ZipEntry[], zipName: string, onProgress?: (done: number, total: number) => void) {
  const { downloadZip: zip } = await import('client-zip');
  let done = 0;
  async function* entries() {
    for (const f of files) {
      const { url } = await fileLink(f.id);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Falha ao baixar ${f.name}`);
      yield { name: f.name, input: res, lastModified: f.uploadedAt ? new Date(f.uploadedAt) : new Date() };
      onProgress?.(++done, files.length);
    }
  }
  const blob = await zip(entries()).blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = zipName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}
