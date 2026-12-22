/**
 * Trail of a task for the site timeline: what happened to each revision and who did it (delivered,
 * who uploaded the files, review started, approved or rejected and why, sent to the client, the
 * client's answer, pendencies, the release by hand). Built from the append-only activity events.
 *
 * Pure rules: the service loads the events, this groups and labels them.
 */

export const TRAIL_KINDS = [
  'STARTED',
  'DELIVERED',
  'RECALLED',
  'REVIEW_STARTED',
  'APPROVED',
  'REJECTED',
  'SENT',
  'CLIENT_APPROVED',
  'CLIENT_RETURNED',
  'PENDING',
  'PENDING_SOLVED',
  'RELEASED',
] as const;
export type TrailKind = (typeof TRAIL_KINDS)[number];

/** STATE event action → trail entry (the other actions — automatic moves, On hold — stay out). */
const OF_ACTION: Record<string, TrailKind> = {
  START: 'STARTED',
  DELIVER: 'DELIVERED',
  RECALL: 'RECALLED',
  START_REVIEW: 'REVIEW_STARTED',
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  SEND_TO_CLIENT: 'SENT',
  CLIENT_APPROVE: 'CLIENT_APPROVED',
  CLIENT_RETURN: 'CLIENT_RETURNED',
  PEND: 'PENDING',
  UNPEND: 'PENDING_SOLVED',
};

export interface TrailEvent {
  activity_id: string;
  kind: string;
  action: string | null;
  revision: number;
  reason: string | null;
  category: string | null;
  data: Record<string, unknown> | null;
  created_at: Date;
  user_name: string | null;
  user_role: string | null;
}

export interface TrailEntry {
  kind: TrailKind;
  at: Date;
  /** Who did it (null: the system). Internal names become "Equipe Rollup" for an executor. */
  by: string | null;
  /** Done by the Rollup team on the board in the executor's place. */
  byTeamMove: boolean;
  /** Rejection category (internal review). */
  category: string | null;
  /** Why it was rejected or returned by the client. */
  reason: string | null;
  /** DELIVERED: who uploaded the files of this revision, when not only who delivered. */
  uploadedBy: string[];
}

export interface TrailRound {
  revision: number;
  entries: TrailEntry[];
}

/**
 * Groups the events of one task by revision (oldest first), each one in time order. A rejection
 * or a client return belongs to the revision it judged (the event keeps the revision before the
 * increment). `uploaders` = names who uploaded the delivered files of each revision.
 */
export function trailOf(
  events: TrailEvent[],
  uploaders: Map<number, string[]>,
  opts: { partnerView: boolean },
): TrailRound[] {
  const nameOf = (e: TrailEvent) =>
    opts.partnerView && e.user_role !== 'PARTNER' && e.user_name ? 'Equipe Rollup' : e.user_name;
  const rounds = new Map<number, TrailEntry[]>();
  const sorted = [...events].sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
  for (const e of sorted) {
    const kind =
      e.kind === 'STATE'
        ? OF_ACTION[e.action ?? '']
        : e.kind === 'RELEASE' && e.action === 'MANUAL'
          ? 'RELEASED'
          : undefined;
    if (!kind) continue;
    const by = nameOf(e);
    const files = kind === 'DELIVERED' ? (uploaders.get(e.revision) ?? []) : [];
    // Only worth saying when someone else uploaded (e.g. the team uploaded the correction).
    const shownFiles = !opts.partnerView && files.some((n) => n !== by) ? files : [];
    const entry: TrailEntry = {
      kind,
      at: e.created_at,
      by,
      byTeamMove: e.data?.source === 'ADMIN_MOVE',
      category: kind === 'REJECTED' ? e.category : null,
      reason: kind === 'REJECTED' || kind === 'CLIENT_RETURNED' ? e.reason : null,
      uploadedBy: shownFiles,
    };
    rounds.set(e.revision, [...(rounds.get(e.revision) ?? []), entry]);
  }
  return [...rounds.entries()]
    .sort(([a], [b]) => a - b)
    .map(([revision, entries]) => ({ revision, entries }));
}
