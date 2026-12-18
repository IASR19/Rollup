import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { activityKeys } from '@/features/activities/queries';
import { api } from '@/shared/api/client';

import type { BoardConfig, BoardView, ColumnDraft } from './types';

const boardKeys = {
  view: (projectId: string) => ['board', projectId, 'view'] as const,
  config: (projectId: string) => ['board', projectId, 'config'] as const,
};

/** The columns of a project's board, in order, as this user sees them. */
export function useBoardColumns(projectId: string) {
  return useQuery({
    queryKey: boardKeys.view(projectId),
    queryFn: () => api.get<BoardView>(`/projects/${projectId}/board`),
    enabled: Boolean(projectId),
  });
}

/** Everything the configuration edits (superadmin). */
export function useBoardConfig(projectId: string) {
  return useQuery({
    queryKey: boardKeys.config(projectId),
    queryFn: () => api.get<BoardConfig>(`/projects/${projectId}/board/config`),
  });
}

/** Every change answers with the whole configuration; the board and its cards are refreshed. */
function useBoardChange<T>(projectId: string, call: (input: T) => Promise<BoardConfig>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: call,
    onSuccess: (res) => {
      qc.setQueryData(boardKeys.config(projectId), res);
      void qc.invalidateQueries({ queryKey: boardKeys.view(projectId) });
      void qc.invalidateQueries({ queryKey: activityKeys.all });
    },
    // Someone else changed the board meanwhile: show how it stands.
    onError: () => void qc.invalidateQueries({ queryKey: boardKeys.config(projectId) }),
  });
}

export const useSaveOrder = (projectId: string) => useBoardChange(projectId, (keys: string[]) => api.put<BoardConfig>(`/projects/${projectId}/board/order`, { keys }));

export const useSaveColumn = (projectId: string) =>
  useBoardChange(projectId, ({ id, draft }: { id: string | null; draft: ColumnDraft }) =>
    id ? api.put<BoardConfig>(`/projects/${projectId}/board/columns/${id}`, draft) : api.post<BoardConfig>(`/projects/${projectId}/board/columns`, draft),
  );

export const useDeleteColumn = (projectId: string) => useBoardChange(projectId, (id: string) => api.delete<BoardConfig>(`/projects/${projectId}/board/columns/${id}`));

export const useCopyBoard = (projectId: string) =>
  useBoardChange(projectId, (fromProjectId: string) => api.post<BoardConfig>(`/projects/${projectId}/board/copy`, { fromProjectId }));
