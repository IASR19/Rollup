export interface AiOverview {
  /** YYYY-MM */
  month: string;
  model: { id: string; label: string };
  topupsMicroUsd: number;
  spentTotalMicroUsd: number;
  balanceMicroUsd: number;
  usdBrlRate: number | null;
  monthSpentMicroUsd: number;
  monthCalls: number;
  monthReviews: number;
  /** The Rollup Bot's part of the month's spend, and the questions it was paid for. */
  monthChatMicroUsd: number;
  monthChatQuestions: number;
  pendingProjection: { valueMicroUsd: number | null; docs: number; undatedDocs: number };
  paceProjection: { valueMicroUsd: number | null; chatMicroUsd: number; elapsedDays: number; daysInMonth: number };
  overBalanceMicroUsd: number | null;
  estimatedEntries: number;
  unpricedModels: string[];
  /** `microUsd` is the day's total; `chatMicroUsd` the Rollup Bot's part of it. */
  dailySpend: { date: string; microUsd: number; chatMicroUsd: number }[];
  byType: { typeId: string; typeName: string; microUsd: number; reviews: number }[];
}

export interface ModelPrice {
  inputMicroUsd: number;
  cacheWriteMicroUsd: number;
  cacheReadMicroUsd: number;
  outputMicroUsd: number;
}
export type PriceTable = Record<string, ModelPrice>;
export type PriceField = keyof ModelPrice;

/** Who has the Rollup Bot; superadmins always do. */
export type ChatAudience = 'EVERYONE' | 'ADMINS' | 'SUPERADMINS';

export interface AiSettings {
  model: string;
  models: { id: string; label: string }[];
  prices: PriceTable;
  usdBrlRate: number | null;
  rankingMinDocs: number;
  /** Rollup Bot questions per person per day (1..500). */
  chatDailyLimit: number;
  chatAudience: ChatAudience;
}

/** Rollup Bot in a month (numbers only: the conversations are private). */
export interface AiChatStats {
  month: string;
  questions: number;
  microUsd: number;
  avgMicroUsd: number | null;
  byPerson: { userId: string; name: string; role: 'ADMIN' | 'PARTNER'; questions: number; microUsd: number }[];
  byProject: { projectId: string; name: string; questions: number; microUsd: number }[];
}

export interface AiTopup {
  id: string;
  date: string;
  amountMicroUsd: number;
  note: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface AiTopupList {
  items: AiTopup[];
  totalMicroUsd: number;
}

export interface AiTopic {
  id: string;
  name: string;
  uses: number;
  lastUsedAt: string | null;
}

/** Filters of the Efetividade and Rankings tabs (empty string = no filter; `companyId` may be "none"). */
export interface AiFilterValues {
  typeId: string;
  from: string;
  to: string;
  companyId: string;
  partnerId: string;
}

export interface EffectivenessSummary {
  docs: number;
  avgFindings: number;
  avgImportant: number;
  /** 0..1 */
  zeroPct: number;
  failed: number;
  waived: number;
}

export interface EffectivenessItem {
  aiReviewId: string;
  activityId: string;
  siteCode: string;
  typeName: string;
  revision: number;
  partnerName: string | null;
  companyName: string | null;
  finishedAt: string;
  important: number;
  recommended: number;
  autoDelivered: boolean;
  costMicroUsd: number;
}

export interface EffectivenessResult {
  summary: EffectivenessSummary;
  items: EffectivenessItem[];
  total: number;
  page: number;
  pageSize: number;
}

export type RankingKind = 'topics' | 'worst' | 'best';

export interface RankedTopic {
  topicId: string | null;
  topic: string | null;
  section: string;
  occurrences: number;
  docs: number;
  /** 0..1 */
  docsPct: number;
  important: number;
}

export interface RankedPerson {
  partnerId: string;
  partnerName: string;
  companyName: string | null;
  docs: number;
  important: number;
  recommended: number;
  zeroDocs: number;
  importantPerDoc: number;
  recommendedPerDoc: number;
  /** 0..1 */
  zeroPct: number;
}

export type RankingResult = { items: RankedTopic[]; totalDocs: number } | { items: RankedPerson[]; excluded: number; minDocs: number };
