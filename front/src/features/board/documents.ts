import { MAX_UPLOAD_BYTES } from '@/features/activities/FileList';
import type { ActivityCard } from '@/features/activities/types';
import { uploadFile } from '@/features/activities/upload';
import type { Picked } from '@/features/aux-docs/picked';
import { OPEN_STATES } from '@/features/projects/types';
import { ApiError, errorMessage } from '@/shared/api/client';

/** A document of the chosen folder. */
export interface Doc {
  id: string;
  file: File;
  /** Subfolder it is in, from the chosen folder ("" = the folder itself). */
  dir: string;
  /** Why it cannot be sent (type, size). */
  problem: string | null;
}

/** The files of the chosen folder, grouped by subfolder, in name order. */
export function docsOf(picked: Picked, allowed: string[] | undefined): Doc[] {
  const byName = new Intl.Collator('pt-BR', { numeric: true }).compare;
  return picked.files
    .map(({ file, dirs }) => {
      const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
      const problem =
        file.size === 0 ? 'Arquivo vazio' : file.size > MAX_UPLOAD_BYTES ? 'Passa de 2 GB' : allowed && !allowed.includes(ext) ? `Tipo não aceito${ext ? ` (.${ext})` : ''}` : null;
      // dirs[0] is the chosen folder.
      return { file, dir: dirs.slice(1).join('/'), problem };
    })
    .sort((a, b) => byName(a.dir, b.dir) || byName(a.file.name, b.file.name))
    .map((d, i) => ({ ...d, id: `d${i}` }));
}

/** Where the documents of a site go: its first step, which hands them on to the next ones. */
export interface Entry {
  task: ActivityCard;
  /** Names of the next steps, which receive them too. */
  next: string[];
}

/**
 * The first step in the flow of each site that still has work to do, whatever its own state: what
 * is attached to it reaches every later step (PPI, BOQ…). `stepIds` is the pipeline, in order.
 */
export function firstSteps(cards: ActivityCard[], stepIds: string[]): Entry[] {
  const position = new Map(stepIds.map((id, i) => [id, i]));
  const bySite = new Map<string, ActivityCard[]>();
  for (const c of cards) if (c.state !== 'NOT_APPLICABLE' && c.state !== 'PRE_COMPLETED') bySite.set(c.site.id, [...(bySite.get(c.site.id) ?? []), c]);
  return [...bySite.values()]
    .filter((steps) => steps.some((c) => OPEN_STATES.includes(c.state)))
    .map((steps) => {
      const [task, ...next] = steps.sort((a, b) => (position.get(a.projectDeliverableId) ?? 0) - (position.get(b.projectDeliverableId) ?? 0));
      return { task, next: next.map((c) => c.deliverable.name) };
    });
}

export interface Link {
  doc: Doc;
  task: ActivityCard;
}
export const linkKey = (l: Link) => `${l.doc.id}|${l.task.id}`;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The API takes 300 calls a minute from each address; past that, waits for the next window. */
async function patiently<T>(call: () => Promise<T>, pauseMs: number): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 429 || attempt >= 6) throw e;
      await wait(pauseMs);
    }
  }
}

/**
 * The whole office shares one address, so a batch leaves room for the others: each file takes at
 * least 3 calls, and after a first burst one starts every `gapMs` (about 200 calls a minute at most).
 */
const BURST = 20;
export interface Pace {
  gapMs: number;
  pauseMs: number;
}
const PACE: Pace = { gapMs: 1_200, pauseMs: 15_000 };

/**
 * Sends each linked document to its task (attachment of the task, seen by it and the next steps of
 * the site), two at a time. A refused one does not stop the others: returns why, by link.
 */
export async function sendLinks(links: Link[], fieldId: string | null, onProgress: (done: number) => void, { gapMs, pauseMs }: Pace = PACE): Promise<Record<string, string>> {
  const failed: Record<string, string> = {};
  const queue = [...links];
  let done = 0;
  let started = 0;
  let nextStart = 0;
  const worker = async () => {
    for (let l = queue.shift(); l; l = queue.shift()) {
      const { doc, task } = l;
      if (++started > BURST) {
        const at = Math.max(Date.now(), nextStart);
        nextStart = at + gapMs;
        await wait(at - Date.now());
      }
      try {
        await patiently(() => uploadFile(doc.file, { purpose: 'INPUT_PACKAGE', siteId: task.site.id, activityId: task.id, fieldId }), pauseMs);
      } catch (e) {
        failed[linkKey(l)] = e instanceof ApiError ? errorMessage(e) : 'Conexão interrompida. Tente de novo para continuar de onde parou.';
      }
      onProgress(++done);
    }
  };
  await Promise.all([worker(), worker()]);
  return failed;
}
