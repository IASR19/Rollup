import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { ActivityState } from '@/features/projects/types';
import { api } from '@/shared/api/client';

import type { ActivityDetail, ActivityList, ActivitySummary, TransitionAction } from './types';

export const activityKeys = {
  all: ['activities'] as const,
  board: (query: Record<string, string>) => ['activities', 'board', query] as const,
  mine: (query: Record<string, string>) => ['activities', 'mine', query] as const,
  summary: ['activities', 'summary'] as const,
  detail: (id: string) => ['activities', 'detail', id] as const,
};

export function useActivity(id: string) {
  return useQuery({
    queryKey: activityKeys.detail(id),
    queryFn: () => api.get<ActivityDetail>(`/activities/${id}`),
  });
}

export function useBoard(query: Record<string, string>, enabled = true) {
  return useQuery({
    queryKey: activityKeys.board(query),
    queryFn: () => api.get<ActivityList>('/activities', query),
    enabled,
  });
}

export function useMyActivities(query: Record<string, string>) {
  return useQuery({
    queryKey: activityKeys.mine(query),
    queryFn: () => api.get<ActivityList>('/activities/mine', query),
  });
}

export function useMySummary() {
  return useQuery({
    queryKey: activityKeys.summary,
    queryFn: () => api.get<ActivitySummary>('/activities/mine/summary'),
  });
}

export interface TransitionInput {
  id: string;
  action: TransitionAction;
  expectedState: string;
  rejectionCategoryId?: string;
  reason?: string;
  /** Client approval: executor of the next step, when it has none. */
  nextPartnerId?: string;
}

/** Applies a transition; every activity list and the site views are refreshed afterwards. */
/** Board: the admin moves a card to a later column in the executor's place (the executor gets an e-mail). */
export function useMoveActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; to: ActivityState; expectedState: ActivityState; nextPartnerId?: string }) =>
      api.post<ActivityDetail>(`/activities/${id}/move`, body),
    onSuccess: (res) => {
      qc.setQueryData(activityKeys.detail(res.id), res);
    },
    onSettled: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: activityKeys.all }), qc.invalidateQueries({ queryKey: ['sites'] }), qc.invalidateQueries({ queryKey: ['site'] })]);
    },
  });
}

export function useTransition() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: TransitionInput) => api.post<{ activity: ActivityDetail }>(`/activities/${id}/transitions`, body),
    onSuccess: (res) => {
      qc.setQueryData(activityKeys.detail(res.activity.id), res.activity);
    },
    onSettled: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: activityKeys.all }), qc.invalidateQueries({ queryKey: ['sites'] }), qc.invalidateQueries({ queryKey: ['site'] })]);
    },
  });
}
