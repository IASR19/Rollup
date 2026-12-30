import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { ColumnValues } from '@/features/board/types';
import type { ActivityState } from '@/features/projects/types';
import { api } from '@/shared/api/client';

import type { ActivityDetail, ActivityList, ActivitySummary, PendencyOwner, TaskComment, TransitionAction } from './types';

export const activityKeys = {
  all: ['activities'] as const,
  board: (query: Record<string, string>) => ['activities', 'board', query] as const,
  mine: (query: Record<string, string>) => ['activities', 'mine', query] as const,
  summary: ['activities', 'summary'] as const,
  detail: (id: string) => ['activities', 'detail', id] as const,
  // Under `all`: a delivery (with its note) refreshes the discussion too.
  comments: (id: string) => ['activities', 'comments', id] as const,
};

export function useActivity(id: string) {
  return useQuery({
    queryKey: activityKeys.detail(id),
    queryFn: () => api.get<ActivityDetail>(`/activities/${id}`),
  });
}

const COMMENTS_POLL_MS = 30_000;

/** The task's discussion, read again every 30 s while the page is open. */
export function useComments(id: string) {
  return useQuery({
    queryKey: activityKeys.comments(id),
    queryFn: () => api.get<{ items: TaskComment[] }>(`/activities/${id}/comments`),
    refetchInterval: COMMENTS_POLL_MS,
  });
}

export function useAddComment(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api.post<{ items: TaskComment[] }>(`/activities/${id}/comments`, { text }),
    onSuccess: async (res) => {
      // A read already on its way does not have this comment: its answer must not replace this one.
      await qc.cancelQueries({ queryKey: activityKeys.comments(id) });
      qc.setQueryData(activityKeys.comments(id), res);
    },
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

/** Client approval: who does one of the next steps of the site that has no executor yet. */
export interface NextPartner {
  activityId: string;
  partnerId: string;
}

export interface TransitionInput {
  id: string;
  action: TransitionAction;
  expectedState: string;
  rejectionCategoryId?: string;
  reason?: string;
  /** Delivery: the executor's observation. */
  note?: string;
  /** Internal review: an answer for every item of the document's checklist. */
  checklist?: { itemId: string; ok: boolean }[];
  /** Client approval: executor of each next step that has none. */
  nextPartners?: NextPartner[];
}

/** Every activity list and the site views change with a task. */
export function refreshTasks(qc: QueryClient) {
  return Promise.all([qc.invalidateQueries({ queryKey: activityKeys.all }), qc.invalidateQueries({ queryKey: ['sites'] }), qc.invalidateQueries({ queryKey: ['site'] })]);
}

/** One call that changes a task and answers with it. */
function useTaskChange<T extends { id: string }>(call: (input: T) => Promise<ActivityDetail>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (res) => {
      qc.setQueryData(activityKeys.detail(res.id), res);
    },
    onSettled: () => refreshTasks(qc),
  });
}

/** Puts the card in a created column of its step, or takes it out (`columnId` null). */
export const useSetColumn = () =>
  useTaskChange(({ id, ...body }: { id: string; columnId: string | null; expectedState: ActivityState; values?: ColumnValues }) =>
    api.put<ActivityDetail>(`/activities/${id}/column`, body),
  );

export interface OpenPendencyInput {
  id: string;
  expectedState: ActivityState;
  title: string;
  description: string | null;
  raisedOn: string;
  reportedTo: string;
  owner: PendencyOwner;
}

export const useOpenPendency = () => useTaskChange(({ id, ...body }: OpenPendencyInput) => api.post<ActivityDetail>(`/activities/${id}/pendency`, body));

export const useResolvePendency = () =>
  useTaskChange(({ id, ...body }: { id: string; solvedBy: string; solvedOn: string; resolution: string }) => api.post<ActivityDetail>(`/activities/${id}/pendency/resolve`, body));

/** Board: the admin moves a card to a later column in the executor's place (the executor gets an e-mail). */
export const useMoveActivity = () =>
  useTaskChange(({ id, ...body }: { id: string; to: ActivityState; expectedState: ActivityState; nextPartners?: NextPartner[]; columnId?: string; values?: ColumnValues }) =>
    api.post<ActivityDetail>(`/activities/${id}/move`, body),
  );

/** Applies a transition; every activity list and the site views are refreshed afterwards. */
export function useTransition() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: TransitionInput) => api.post<{ activity: ActivityDetail }>(`/activities/${id}/transitions`, body),
    onSuccess: (res) => {
      qc.setQueryData(activityKeys.detail(res.activity.id), res.activity);
    },
    onSettled: () => refreshTasks(qc),
  });
}
