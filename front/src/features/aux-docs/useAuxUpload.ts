import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

import { uploadFile } from '@/features/activities/upload';
import { api, errorMessage } from '@/shared/api/client';

import { folderPaths, type Picked } from './picked';
import { auxKeys } from './types';

export const MAX_AUX_BYTES = 2 * 1024 ** 3;

export interface UploadItem {
  key: string;
  /** Path from where it was dropped ("Templates/modelo.docx"). */
  label: string;
  total: number;
  loaded: number;
  status: 'waiting' | 'sending' | 'done' | 'error';
  error?: string;
}

const key = (dirs: string[]) => dirs.join('/').toLowerCase();

/**
 * Sends what the admin dropped or picked into a folder: first the folder tree (existing folders
 * of the same name are reused), then the files, two at a time, each resumable.
 */
export function useAuxUpload() {
  const qc = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [running, setRunning] = useState(false);
  const seq = useRef(0);

  const patch = (k: string, p: Partial<UploadItem>) => setItems((list) => list.map((i) => (i.key === k ? { ...i, ...p } : i)));

  const send = useCallback(
    async (picked: Picked, projectId: string, folderId: string | null) => {
      if (!picked.files.length && !picked.dirs.length) return;
      const batch = picked.files.map((f) => ({
        ...f,
        key: `${++seq.current}`,
        label: [...f.dirs, f.file.name].join('/'),
      }));
      setItems((list) => [
        ...list.filter((i) => i.status !== 'done'),
        ...batch.map((b) => ({
          key: b.key,
          label: b.label,
          total: b.file.size,
          loaded: 0,
          status: b.file.size > MAX_AUX_BYTES || b.file.size === 0 ? ('error' as const) : ('waiting' as const),
          error: b.file.size > MAX_AUX_BYTES ? 'Passa de 2 GB.' : b.file.size === 0 ? 'Arquivo vazio.' : undefined,
        })),
      ]);
      setRunning(true);
      const folders = new Map<string, string | null>([['', folderId]]);
      try {
        for (const path of folderPaths(picked)) {
          const res = await api.post<{ id: string }>('/aux-docs/folders/path', { projectId, parentId: folderId, path });
          folders.set(key(path), res.id);
        }
      } catch (error) {
        const message = errorMessage(error);
        setItems((list) => list.map((i) => (batch.some((b) => b.key === i.key) && i.status === 'waiting' ? { ...i, status: 'error', error: message } : i)));
        setRunning(false);
        await qc.invalidateQueries({ queryKey: auxKeys.all });
        return;
      }
      await qc.invalidateQueries({ queryKey: auxKeys.all });
      const queue = batch.filter((b) => b.file.size > 0 && b.file.size <= MAX_AUX_BYTES);
      const worker = async () => {
        for (let b = queue.shift(); b; b = queue.shift()) {
          const item = b;
          patch(item.key, { status: 'sending' });
          try {
            await uploadFile(item.file, { purpose: 'AUX_DOC', projectId, folderId: folders.get(key(item.dirs)) ?? folderId }, {
              onProgress: (p) => patch(item.key, { loaded: p.loaded }),
            });
            patch(item.key, { status: 'done', loaded: item.file.size });
            await qc.invalidateQueries({ queryKey: auxKeys.all });
          } catch (error) {
            patch(item.key, { status: 'error', error: errorMessage(error) });
          }
        }
      };
      await Promise.all([worker(), worker()]);
      setRunning(false);
    },
    [qc],
  );

  const clear = useCallback(() => setItems([]), []);
  return { items, running, send, clear };
}
