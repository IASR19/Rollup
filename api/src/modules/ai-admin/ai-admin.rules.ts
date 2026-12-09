/** Price of one model, in micro-dollars per million tokens. */
export interface ModelPrice {
  inputMicroUsd: number;
  cacheWriteMicroUsd: number;
  cacheReadMicroUsd: number;
  outputMicroUsd: number;
}

/** Price table keyed by model id. */
export type PriceTable = Record<string, ModelPrice>;

/** Tokens consumed by one AI call. */
export interface TokenUsage {
  inputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

/** Models the admin can select. */
export const AI_MODELS: readonly { id: string; label: string }[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
];

/** Model used until the admin picks another. */
export const DEFAULT_AI_MODEL = 'claude-opus-5-5';

/** Default prices in micro-dollars per million tokens. */
export const DEFAULT_AI_PRICES: PriceTable = {
  'claude-opus-5-5': {
    inputMicroUsd: 4_000_000,
    cacheWriteMicroUsd: 5_000_000,
    cacheReadMicroUsd: 200_000,
    outputMicroUsd: 20_000_000,
  },
  'claude-sonnet-5-5': {
    inputMicroUsd: 2_000_000,
    cacheWriteMicroUsd: 2_500_000,
    cacheReadMicroUsd: 100_000,
    outputMicroUsd: 10_000_000,
  },
};

/** File extensions the AI review can analyze. */
export const AI_FILE_EXTENSIONS = ['pdf', 'xlsx', 'xlsm'] as const;

/** Subset of AI-analyzable extensions that are spreadsheets. */
export const SPREADSHEET_EXTENSIONS = ['xlsx', 'xlsm'] as const;

/** Max length of a finding topic. */
export const TOPIC_MAX = 80;

/** Min analyzed docs for a person to appear in the rankings. */
export const DEFAULT_RANKING_MIN_DOCS = 3;

/** Cost of one call in integer micro-dollars. */
export function costMicroUsd(usage: TokenUsage, price: ModelPrice): number {
  return Math.round(
    (usage.inputTokens * price.inputMicroUsd +
      usage.cacheWriteTokens * price.cacheWriteMicroUsd +
      usage.cacheReadTokens * price.cacheReadMicroUsd +
      usage.outputTokens * price.outputMicroUsd) /
      1_000_000,
  );
}

/** Picks the responding model's price, else the configured one (estimated), else null. */
export function priceFor(
  responded: string,
  configured: string,
  prices: PriceTable,
): { price: ModelPrice | null; estimated: boolean } {
  if (prices[responded]) return { price: prices[responded], estimated: false };
  return { price: prices[configured] ?? null, estimated: true };
}

/** Tokens of one attempt of a call and the model that served it. */
export interface UsagePart {
  model: string;
  usage: TokenUsage;
}

/**
 * Cost of one call whose attempts may have run on different models (a declined attempt and the
 * fallback that finished it): each attempt at its own model's price. Estimated when any attempt's
 * model has no price (priced at the configured model's).
 */
export function callCostMicroUsd(
  parts: UsagePart[],
  configured: string,
  prices: PriceTable,
): { cost: number; estimated: boolean } {
  let cost = 0;
  let estimated = false;
  for (const part of parts) {
    const { price, estimated: guess } = priceFor(part.model, configured, prices);
    if (price) cost += costMicroUsd(part.usage, price);
    estimated ||= guess;
  }
  return { cost, estimated };
}

/** Calendar window of a 'YYYY-MM' month and the days elapsed as of 'YYYY-MM-DD' today. */
export function monthWindow(
  month: string,
  today: string,
): { from: string; to: string; daysInMonth: number; elapsedDays: number } {
  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(daysInMonth).padStart(2, '0')}`;
  let elapsedDays: number;
  if (today < from) elapsedDays = 0;
  else if (today > to) elapsedDays = daysInMonth;
  else elapsedDays = Number(today.slice(8, 10));
  return { from, to, daysInMonth, elapsedDays };
}

/** Projects the month's spend from the pace so far. */
export function paceProjectionMicroUsd(
  monthSpent: number,
  elapsedDays: number,
  daysInMonth: number,
): number {
  if (elapsedDays <= 0) return 0;
  return Math.round((monthSpent / elapsedDays) * daysInMonth);
}

/** Month spend plus the queue priced at average cost per type; null when history is missing. */
export function pendingProjectionMicroUsd(
  monthSpent: number,
  pending: { typeId: string; count: number }[],
  avgByType: Record<string, number>,
  overallAvg: number | null,
): number | null {
  let total = monthSpent;
  for (const { typeId, count } of pending) {
    if (count <= 0) continue;
    const avg = avgByType[typeId] ?? overallAvg;
    if (avg === null || avg === undefined) return null;
    total += count * avg;
  }
  return total;
}

/** How much the highest projection exceeds spent plus balance; null when covered. */
export function overBalanceMicroUsd(
  projections: (number | null)[],
  monthSpent: number,
  balance: number,
): number | null {
  const known = projections.filter((p): p is number => p !== null);
  if (known.length === 0) return null;
  const over = Math.max(...known) - monthSpent - balance;
  return over > 0 ? over : null;
}

/** Accent-free, lowercase, single-spaced topic name for comparisons. */
export function normalizeTopicName(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Collapses whitespace and cuts to TOPIC_MAX; uses the fallback when empty. */
export function cleanTopic(raw: string, fallback: string): string {
  // No angle brackets: the topics go back to the AI inside a <temas> tag.
  const clean = (s: string) =>
    s.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TOPIC_MAX).trim();
  return clean(raw) || clean(fallback);
}

/** Per-person aggregate of analyzed documents. */
export interface PersonRow {
  partnerId: string;
  partnerName: string;
  companyName: string | null;
  docs: number;
  important: number;
  recommended: number;
  zeroDocs: number;
}

/** A person row with ratios (zeroPct is 0..1). */
export interface RankedPerson extends PersonRow {
  importantPerDoc: number;
  recommendedPerDoc: number;
  zeroPct: number;
}

/** Ranks people by suggestions per document, dropping those under minDocs. */
export function rankPeople(
  rows: PersonRow[],
  kind: 'worst' | 'best',
  minDocs: number,
): { items: RankedPerson[]; excluded: number } {
  const eligible = rows.filter((r) => r.docs >= minDocs);
  const items: RankedPerson[] = eligible.map((r) => ({
    ...r,
    importantPerDoc: r.important / r.docs,
    recommendedPerDoc: r.recommended / r.docs,
    zeroPct: r.zeroDocs / r.docs,
  }));
  items.sort((a, b) => {
    if (kind === 'worst') {
      return (
        b.importantPerDoc - a.importantPerDoc ||
        1 - b.zeroPct - (1 - a.zeroPct) ||
        b.docs - a.docs ||
        a.partnerName.localeCompare(b.partnerName)
      );
    }
    return (
      a.importantPerDoc - b.importantPerDoc ||
      b.zeroPct - a.zeroPct ||
      b.docs - a.docs ||
      a.partnerName.localeCompare(b.partnerName)
    );
  });
  return { items, excluded: rows.length - eligible.length };
}
