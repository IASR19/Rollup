import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/shared/api/client';

import type { CompanyRow, PartnerRow } from '@/features/admin/types';

import type { AiChatStats, AiFilterValues, AiOverview, AiSettings, AiTopic, AiTopupList, ChatAudience, EffectivenessResult, PriceTable, RankingKind, RankingResult } from './types';

export const aiAdminKeys = {
  all: ['ai-admin'] as const,
  overview: (month: string) => ['ai-admin', 'overview', month] as const,
  chat: (month: string) => ['ai-admin', 'chat', month] as const,
  settings: ['ai-admin', 'settings'] as const,
  topups: ['ai-admin', 'topups'] as const,
  topics: ['ai-admin', 'topics'] as const,
};

/** `month` empty = the current month (the API decides). */
export function useAiOverview(month: string) {
  return useQuery({
    queryKey: aiAdminKeys.overview(month),
    queryFn: () => api.get<AiOverview>('/ai-admin/overview', { month }),
  });
}

/** Rollup Bot's numbers in the month (`month` empty = the current one). */
export function useAiChatStats(month: string) {
  return useQuery({
    queryKey: aiAdminKeys.chat(month),
    queryFn: () => api.get<AiChatStats>('/ai-admin/chat', { month }),
  });
}

/** Filters → query string of the API (`companyId=none` = executors without a company). */
export function filterQuery(f: AiFilterValues, withPartner: boolean) {
  return {
    typeId: f.typeId || undefined,
    from: f.from || undefined,
    to: f.to || undefined,
    companyId: f.companyId || undefined,
    partnerId: withPartner ? f.partnerId || undefined : undefined,
  };
}

export function useAiEffectiveness(f: AiFilterValues, page: number) {
  return useQuery({
    queryKey: ['ai-admin', 'effectiveness', f, page] as const,
    queryFn: () => api.get<EffectivenessResult>('/ai-admin/effectiveness', { ...filterQuery(f, false), page, pageSize: 50 }),
    placeholderData: (prev) => prev,
  });
}

export function useAiRankings(kind: RankingKind, f: AiFilterValues) {
  return useQuery({
    queryKey: ['ai-admin', 'rankings', kind, f] as const,
    queryFn: () => api.get<RankingResult>('/ai-admin/rankings', { kind, ...filterQuery(f, kind === 'topics') }),
  });
}

/** Same keys as the Executores page, so both share the cache. */
export const useAiCompanies = () => useQuery({ queryKey: ['companies'], queryFn: () => api.get<{ items: CompanyRow[] }>('/companies') });
export const useAiPartners = () => useQuery({ queryKey: ['partners'], queryFn: () => api.get<{ items: PartnerRow[] }>('/partners') });

export const useAiSettings = () => useQuery({ queryKey: aiAdminKeys.settings, queryFn: () => api.get<AiSettings>('/ai-admin/settings') });
export const useAiTopups = () => useQuery({ queryKey: aiAdminKeys.topups, queryFn: () => api.get<AiTopupList>('/ai-admin/topups') });
export const useAiTopics = () => useQuery({ queryKey: aiAdminKeys.topics, queryFn: () => api.get<{ items: AiTopic[] }>('/ai-admin/topics') });

/** Money and prices change the overview too, so every `ai-admin` query is refreshed. */
function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: aiAdminKeys.all });
}

export type SettingsPatch = Partial<{ model: string; prices: PriceTable; usdBrlRate: number | null; rankingMinDocs: number; chatDailyLimit: number; chatAudience: ChatAudience }>;

export function useUpdateAiSettings() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (patch: SettingsPatch) => api.patch<AiSettings>('/ai-admin/settings', patch), onSuccess: refresh });
}

export function useCreateTopup() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: { date: string; amountMicroUsd: number; note?: string }) => api.post('/ai-admin/topups', body),
    onSuccess: refresh,
  });
}

export function useDeleteTopup() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.delete(`/ai-admin/topups/${id}`, { reason }),
    onSuccess: refresh,
  });
}

export function useRenameTopic() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.patch(`/ai-admin/topics/${id}`, { name }),
    onSuccess: refresh,
  });
}

export function useMergeTopic() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, intoId }: { id: string; intoId: string }) => api.post<{ intoId: string; moved: number }>(`/ai-admin/topics/${id}/merge`, { intoId }),
    onSuccess: refresh,
  });
}
