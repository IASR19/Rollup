/** A project in the "Docs auxiliares" picker (executors see a confidential project's nickname). */
export interface AuxProject {
  id: string;
  name: string;
  active: boolean;
  files: number;
  updatedAt: string | null;
}

export interface AuxFolder {
  id: string;
  name: string;
  /** Direct subfolders. */
  folders: number;
  /** Documents at every level below. */
  files: number;
  updatedAt: string;
  updatedBy: string | null;
}

export interface AuxDoc {
  id: string;
  name: string;
  extension: string;
  sizeBytes: number;
  updatedAt: string;
  /** Who sent this version ("Equipe Rollup" for executors). */
  updatedBy: string | null;
}

export interface AuxListing {
  project: { id: string; name: string; active: boolean };
  folderId: string | null;
  /** Root to the open folder (empty at the project's root). */
  path: { id: string; name: string }[];
  folders: AuxFolder[];
  files: AuxDoc[];
}

export interface AuxTree {
  items: { id: string; path: string; sizeBytes: number; updatedAt: string }[];
  totalBytes: number;
}

export const auxKeys = {
  projects: ['aux-docs', 'projects'] as const,
  folder: (projectId: string, folderId: string | null) => ['aux-docs', 'folder', projectId, folderId ?? 'root'] as const,
  all: ['aux-docs'] as const,
};
