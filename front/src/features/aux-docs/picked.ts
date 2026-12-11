/**
 * What the admin dropped or picked from the computer, as files with the folders they sit in
 * (relative to where they are being sent). Folders the browser shows as empty are kept so the same
 * tree shows up on the platform.
 */
export interface PickedFile {
  file: File;
  /** Folder names from the drop point down, e.g. ["Templates", "Rev 1"]; [] = right here. */
  dirs: string[];
}

export interface Picked {
  files: PickedFile[];
  /** Every folder of the drop, empty ones included. */
  dirs: string[][];
}

/** System leftovers nobody means to share (Windows, macOS, Office lock files). */
export function isJunk(name: string) {
  return /^(thumbs\.db|desktop\.ini|\.ds_store)$/i.test(name) || name.startsWith('~$');
}

/** Distinct folder paths, parents before children (each one is created once, in order). */
export function folderPaths(picked: Picked): string[][] {
  const seen = new Map<string, string[]>();
  for (const dirs of [...picked.dirs, ...picked.files.map((f) => f.dirs)])
    for (let i = 1; i <= dirs.length; i++) {
      const path = dirs.slice(0, i);
      const key = path.join('/').toLowerCase();
      // Same folder in another case: the platform has one, the first spelling names it.
      if (!seen.has(key)) seen.set(key, path);
    }
  return [...seen.values()].sort((a, b) => a.length - b.length);
}

/** "Enviar pasta" (input webkitdirectory): each file carries its path from the chosen folder. */
export function fromFileList(list: FileList | File[]): Picked {
  const files: PickedFile[] = [];
  for (const file of Array.from(list)) {
    if (isJunk(file.name)) continue;
    const parts = (file.webkitRelativePath || file.name).split('/').filter(Boolean);
    files.push({ file, dirs: parts.slice(0, -1) });
  }
  return { files, dirs: [] };
}

function readFile(entry: FileSystemFileEntry) {
  return new Promise<File>((resolve, reject) => entry.file(resolve, reject));
}

/** A directory's children; the browser hands them out in batches until an empty one. */
async function readAll(dir: FileSystemDirectoryEntry) {
  const reader = dir.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return all;
    all.push(...batch);
  }
}

/** Dropped files and folders, walked all the way down. */
export async function fromDataTransfer(dt: DataTransfer): Promise<Picked> {
  // Entries must be taken synchronously, before the first await (the list empties afterwards).
  const entries = Array.from(dt.items)
    .filter((i) => i.kind === 'file')
    .map((i) => i.webkitGetAsEntry?.() ?? null);
  if (!entries.length || entries.some((e) => e === null)) return fromFileList(dt.files);
  const picked: Picked = { files: [], dirs: [] };
  const walk = async (entry: FileSystemEntry, dirs: string[]): Promise<void> => {
    if (entry.isFile) {
      if (!isJunk(entry.name)) picked.files.push({ file: await readFile(entry as FileSystemFileEntry), dirs });
      return;
    }
    const path = [...dirs, entry.name];
    picked.dirs.push(path);
    for (const child of await readAll(entry as FileSystemDirectoryEntry)) await walk(child, path);
  };
  for (const entry of entries) await walk(entry!, []);
  return picked;
}
