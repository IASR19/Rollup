export interface FinanceItem {
  activityId: string;
  siteCode: string;
  deliverable: string;
  project: string;
  clientApprovedAt: string | null;
  amountCents: number;
}

export interface PayoutRow {
  id: string;
  partner: { id: string; name: string };
  month: string;
  paidOn: string;
  totalCents: number;
  itemsCount: number;
  notes: string | null;
  createdAt: string;
}

export interface PayoutDetail extends PayoutRow {
  items: FinanceItem[];
}

export interface FinanceSummary {
  currentMonth: string;
  totals: { forecastCents: number; receivableCents: number; paidCents: number; missingPrice: number };
  unpricedSteps: number;
  partners: {
    id: string;
    name: string;
    active: boolean;
    forecastCents: number;
    forecastCount: number;
    receivableCents: number;
    receivableCount: number;
    missingPrice: number;
    paidCents: number;
  }[];
}

export interface ClosingPreview {
  month: string;
  alreadyClosed: number;
  missingPrice: number;
  totalCents: number;
  partners: { id: string; name: string; count: number; totalCents: number }[];
}

export interface MyFinance {
  money: {
    forecastCents: number;
    forecastCount: number;
    forecastUnpriced: number;
    receivableCents: number;
    receivableCount: number;
    receivedCents: number;
  };
  work: {
    todo: number;
    late: number;
    inReview: number;
    withClient: number;
    clientApproved: number;
    approvedThisMonth: number;
  };
  receivable: FinanceItem[];
  payouts: { id: string; month: string; paidOn: string; totalCents: number; itemsCount: number }[];
}
