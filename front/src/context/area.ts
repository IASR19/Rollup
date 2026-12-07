import { useAuth } from './AuthContext';

/**
 * Where the signed-in user's pages live and what they may do there.
 * The PMO opens the admin pages under /pmo, read-only: it sees everything except money and
 * changes nothing (`canEdit` false). UX only: the API refuses every write to the PMO anyway.
 */
export interface Area {
  /** Root of the user's pages: /admin, /pmo or /parceiro. */
  base: string;
  /** Reads everything the admin reads (admin and PMO). */
  seesAll: boolean;
  /** Creates, edits, imports, assigns, reviews, deletes (admin only). */
  canEdit: boolean;
}

const AREAS = {
  ADMIN: { base: '/admin', seesAll: true, canEdit: true },
  PMO: { base: '/pmo', seesAll: true, canEdit: false },
  PARTNER: { base: '/parceiro', seesAll: false, canEdit: false },
} as const satisfies Record<string, Area>;

export function areaOf(role: keyof typeof AREAS | undefined): Area {
  return role ? AREAS[role] : AREAS.PARTNER;
}

export function useArea(): Area {
  return areaOf(useAuth().user?.role);
}
