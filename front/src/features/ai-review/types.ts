export type AiReviewStatus = 'QUEUED' | 'PROCESSING' | 'DONE' | 'FAILED' | 'WAIVED';
export type AiFindingSeverity = 'IMPORTANT' | 'RECOMMENDED';

/** What the task detail carries about the gate (details: GET /activities/:id/ai-review). */
export interface ActivityAiReview {
  required: boolean;
  status: AiReviewStatus | null;
  /** Why it failed (FILE_UNREADABLE: the executor uploads another file and asks again). */
  errorCode?: string | null;
  /** Done, but after a recall the analysed file was swapped: asked again before delivering. */
  stale?: boolean;
  /** The executor's note left with the request, for the delivery still to be made. */
  deliveryNote?: string | null;
}

export interface AiFindingView {
  severity: AiFindingSeverity;
  section: string;
  location: string;
  problem: string;
  premise: string | null;
  suggestion: string;
}

/** Same shape as the API (ai-review.dto.ts). `summary` and `findings` reach the task's executor only. */
export interface AiReviewView {
  required: boolean;
  status: AiReviewStatus | null;
  errorCode?: string | null;
  requestedAt?: string | null;
  finishedAt?: string | null;
  autoDelivered?: boolean;
  scopePartial?: boolean;
  eligibleFileName: string | null;
  fileName?: string | null;
  /** Same as ActivityAiReview.stale. */
  stale?: boolean;
  summary?: string | null;
  findings?: AiFindingView[];
}

/** A premises PDF as listed on the project settings. */
export interface PremiseItem {
  id: string;
  name: string;
  originalName: string;
  sizeBytes: number;
  uploadedAt: string | null;
}
