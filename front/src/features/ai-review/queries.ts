import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { activityKeys } from '@/features/activities/queries';
import { api } from '@/shared/api/client';

import type { AiReviewStatus, AiReviewView, PremiseItem } from './types';

const RUNNING: (AiReviewStatus | null | undefined)[] = ['QUEUED', 'PROCESSING'];

/** Everything a finished analysis changes: the task (gate, auto delivery) and the lists. */
export function invalidateAfterReview(qc: QueryClient, activityId: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: aiReviewKeys.detail(activityId) }),
    qc.invalidateQueries({ queryKey: activityKeys.detail(activityId) }),
    qc.invalidateQueries({ queryKey: activityKeys.all }),
    qc.invalidateQueries({ queryKey: ['sites'] }),
    qc.invalidateQueries({ queryKey: ['site'] }),
  ]);
}

export const aiReviewKeys = {
  detail: (activityId: string) => ['ai-review', activityId] as const,
  premises: (projectId: string) => ['ai-review', 'premises', projectId] as const,
};

export const AI_REVIEW_POLL_MS = 15_000;

/** The review of a task; while the analysis runs it is read again every 15 s. */
export function useAiReview(activityId: string, enabled = true) {
  const qc = useQueryClient();
  const previous = useRef<AiReviewStatus | null | undefined>(undefined);
  const query = useQuery({
    queryKey: aiReviewKeys.detail(activityId),
    queryFn: () => api.get<AiReviewView>(`/activities/${activityId}/ai-review`),
    enabled,
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      return RUNNING.includes(status) ? AI_REVIEW_POLL_MS : false;
    },
  });
  // The polling saw the analysis end: the task detail (gate, auto delivery) is stale now.
  const status = query.data?.status;
  useEffect(() => {
    if (RUNNING.includes(previous.current) && status && !RUNNING.includes(status)) void invalidateAfterReview(qc, activityId);
    previous.current = status;
  }, [status, qc, activityId]);
  return query;
}

/** Request, retry and waiver; the review and the task (the gate and the auto delivery) are refreshed. */
export function useAiReviewAction(activityId: string) {
  const qc = useQueryClient();
  const refresh = () => invalidateAfterReview(qc, activityId);
  const base = `/activities/${activityId}/ai-review`;
  return {
    request: useMutation({ mutationFn: (note: string | undefined) => api.post<AiReviewView>(base, { note }), onSettled: refresh }),
    retry: useMutation({ mutationFn: () => api.post<AiReviewView>(`${base}/retry`), onSettled: refresh }),
    waive: useMutation({ mutationFn: (reason: string) => api.post<AiReviewView>(`${base}/waive`, { reason }), onSettled: refresh }),
  };
}

/** Premises PDFs of a project (Configuração do projeto). */
export function usePremises(projectId: string) {
  return useQuery({
    queryKey: aiReviewKeys.premises(projectId),
    queryFn: () => api.get<PremiseItem[]>(`/projects/${projectId}/premises`),
  });
}
