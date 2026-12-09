import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/shared/api/client';

import type { ChatConversation, ChatMessage, ChatProjects } from './types';

export const chatKeys = {
  all: ['chat'] as const,
  projects: ['chat', 'projects'] as const,
  conversation: (projectId: string) => ['chat', 'conversation', projectId] as const,
  unread: ['chat', 'unread'] as const,
};

/** While a question waits for its answer the conversation is read again this often. */
export const CHAT_POLL_MS = 2_000;
/** The menu's "new answer" mark. */
export const CHAT_UNREAD_POLL_MS = 60_000;
const PAGE = 40;

export function useChatProjects() {
  return useQuery({ queryKey: chatKeys.projects, queryFn: () => api.get<ChatProjects>('/chat/projects') });
}

/** Remembers the project (server side: it holds on any device). */
export function useSelectChatProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.put<ChatProjects>('/chat/project', { projectId }),
    onSuccess: (data) => qc.setQueryData(chatKeys.projects, data),
  });
}

/**
 * The conversation, newest page first (`pages[0]`); older pages are loaded on demand. Polled every
 * 2 s only while a question is pending.
 */
export function useChatConversation(projectId: string) {
  return useInfiniteQuery({
    queryKey: chatKeys.conversation(projectId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.get<ChatConversation>(`/chat/projects/${projectId}/messages`, { limit: PAGE, before: pageParam }),
    getNextPageParam: (last) => (last.hasMore && last.messages.length ? last.messages[0].createdAt : undefined),
    refetchInterval: (q) => (q.state.data?.pages[0]?.pending ? CHAT_POLL_MS : false),
  });
}

/** Every message of the loaded pages, oldest first. */
export function flatten(pages: ChatConversation[] | undefined): ChatMessage[] {
  return (pages ?? [])
    .slice()
    .reverse()
    .flatMap((p) => p.messages);
}

export function useChatActions(projectId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: chatKeys.conversation(projectId) });
  return {
    send: useMutation({
      mutationFn: (body: { text: string; fileIds: string[] }) => api.post<ChatMessage>(`/chat/projects/${projectId}/messages`, body),
      onSettled: refresh,
    }),
    retry: useMutation({
      mutationFn: (messageId: string) => api.post<ChatMessage>(`/chat/messages/${messageId}/retry`),
      onSettled: refresh,
    }),
    read: useMutation({
      mutationFn: () => api.post<void>(`/chat/projects/${projectId}/read`),
      onSuccess: () => qc.invalidateQueries({ queryKey: chatKeys.unread }),
    }),
  };
}

/** Conversations with an answer not seen yet (menu mark). */
export function useChatUnread(enabled: boolean) {
  return useQuery({
    queryKey: chatKeys.unread,
    queryFn: () => api.get<{ count: number }>('/chat/unread'),
    enabled,
    refetchInterval: CHAT_UNREAD_POLL_MS,
  });
}
