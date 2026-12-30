import { Transform } from 'class-transformer';
import { IsOptional, IsString, Length, MaxLength } from 'class-validator';

import { AiReviewStatus } from '../../pipeline/pipeline.rules';
import { AiFindingSeverity } from '../entities/ai-review-finding.entity';

/** Pre-review request; the executor's note goes with the delivery, automatic or by hand. */
export class RequestAiReviewDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}

/** Admin releases the delivery without the AI pre-review. */
export class WaiveAiReviewDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 500)
  reason: string;
}

export interface AiFindingView {
  severity: AiFindingSeverity;
  section: string;
  location: string;
  problem: string;
  premise: string | null;
  suggestion: string;
}

/**
 * The AI pre-review of a task. Without a row only `required`, `status` (null) and
 * `eligibleFileName` are sent. `summary` and `findings` go to the task's executor only.
 */
export interface AiReviewView {
  required: boolean;
  status: AiReviewStatus | null;
  errorCode?: string | null;
  requestedAt?: Date | null;
  finishedAt?: Date | null;
  autoDelivered?: boolean;
  scopePartial?: boolean;
  /** The file a new request would analyse (latest one of the current revision). */
  eligibleFileName: string | null;
  /** The file analysed (or to be analysed) by the existing request. */
  fileName?: string | null;
  /**
   * Done, but the delivery was taken back (RECALL) and the analysed file is no longer the one that
   * would be delivered: the gate asks for the pre-review again (same row, reopened).
   */
  stale?: boolean;
  summary?: string | null;
  findings?: AiFindingView[];
}
