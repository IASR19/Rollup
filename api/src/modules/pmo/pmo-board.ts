import { ActivityState } from '../pipeline/pipeline.rules';

/**
 * "Status interno" of a PMTS: where its documents are on Rollup's board (the activities), next to
 * what the PMO sheet says. One per document: the WR (Pré-Solução), the PPI and the BOQ.
 *
 * Pure rules: the SQL is built here, the service only runs it.
 */

/** The documents shown, and their catalog code. */
export const BOARD_DOCS = { wr: 'PRE-SOLUCAO', ppi: 'PPI', boq: 'BOQ' } as const;
export type BoardDoc = keyof typeof BOARD_DOCS;
export const BOARD_DOC_KEYS = Object.keys(BOARD_DOCS) as BoardDoc[];

/**
 * In the order of the work: the position is the rank, so the most advanced card wins when the same
 * PMTS is a site in more than one project. NOT_APPLICABLE comes first: any real card beats it.
 */
export const INTERNAL_STATUSES = [
  'NOT_APPLICABLE',
  'TO_RELEASE',
  'ON_HOLD',
  'TODO',
  'PENDING',
  'DOING',
  'REVIEW',
  'TO_SEND',
  'CLIENT',
  'DONE',
] as const;
export type InternalStatus = (typeof INTERNAL_STATUSES)[number];

/** Board state → status interno. */
export const INTERNAL_OF_STATE: Record<ActivityState, InternalStatus> = {
  [ActivityState.NOT_APPLICABLE]: 'NOT_APPLICABLE',
  [ActivityState.BLOCKED]: 'TO_RELEASE',
  [ActivityState.ON_HOLD]: 'ON_HOLD',
  [ActivityState.TODO]: 'TODO',
  [ActivityState.IN_PROGRESS]: 'DOING',
  [ActivityState.PENDING]: 'PENDING',
  [ActivityState.DELIVERED]: 'REVIEW',
  [ActivityState.IN_REVIEW]: 'REVIEW',
  [ActivityState.APPROVED]: 'TO_SEND',
  [ActivityState.SENT_TO_CLIENT]: 'CLIENT',
  [ActivityState.CLIENT_APPROVED]: 'DONE',
  [ActivityState.PRE_COMPLETED]: 'DONE',
};

export const rankOf = (status: InternalStatus) => INTERNAL_STATUSES.indexOf(status);

/** Rank (see INTERNAL_STATUSES) back to the status; null: no card on the board. */
export function internalOf(rank: number | null | undefined): InternalStatus | null {
  if (rank === null || rank === undefined) return null;
  return INTERNAL_STATUSES[rank] ?? null;
}

/** SQL column of each document's rank in the board join (alias b). */
export const boardColumn = (doc: BoardDoc) => `b.${doc}_rank`;

/**
 * Derived table (one row per PMTS = sites.client_code) with the rank of the most advanced card of
 * each document, in any project. With a project (the SQL parameter of its id, e.g. "$1"), that
 * project's card wins when the PMTS is one of its sites; otherwise the other projects still tell.
 * Joined as `b` on b.client_code = p.pmts.
 */
export function boardJoinSql(projectParam: string | null = null): string {
  const rank = `CASE a.state ${Object.entries(INTERNAL_OF_STATE)
    .map(([state, status]) => `WHEN '${state}' THEN ${rankOf(status)}`)
    .join(' ')} END`;
  const columns = BOARD_DOC_KEYS.map((doc) => {
    const ofDoc = `dt.code = '${BOARD_DOCS[doc]}'`;
    const anyProject = `MAX(${rank}) FILTER (WHERE ${ofDoc})`;
    const value = projectParam
      ? `COALESCE(MAX(${rank}) FILTER (WHERE ${ofDoc} AND a.project_id = ${projectParam}), ${anyProject})`
      : anyProject;
    return `${value} AS ${doc}_rank`;
  }).join(', ');
  const codes = BOARD_DOC_KEYS.map((doc) => `'${BOARD_DOCS[doc]}'`).join(', ');
  return `LEFT JOIN (
            SELECT bs.client_code, ${columns}
              FROM activities a
              JOIN sites bs ON bs.id = a.site_id AND bs.deleted_at IS NULL AND bs.client_code IS NOT NULL
              JOIN projects bp ON bp.id = a.project_id AND bp.deleted_at IS NULL
              JOIN deliverable_types dt ON dt.id = a.deliverable_type_id AND dt.code IN (${codes})
             WHERE a.deleted_at IS NULL
             GROUP BY bs.client_code
          ) b ON b.client_code = p.pmts`;
}
