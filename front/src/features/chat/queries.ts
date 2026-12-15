import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, ApiError } from '@/shared/api/client';

import type { ChatConversation, ChatConversations, ChatMessage, ChatProjects, ChatSent } from './types';

export const chatKeys = {
  all: ['chat'] as const,
  projects: ['chat', 'projects'] as const,
  conversations: (projectId: string) => ['chat', 'conversations', projectId] as const,
  conversation: (projectId: string, conversationId: string) => ['chat', 'conversation', projectId, conversationId] as const,
  unread: ['chat', 'unread'] as const,
};

/** While a question waits for its answer the conversation is read again this often. */
export const CHAT_POLL_MS = 2_000;
/** The menu's "new answer" mark. */
export const CHAT_UNREAD_POLL_MS = 60_000;
const PAGE = 40;

/** The chat was turned off in Gestão de IA. */
export const isChatDisabled = (error: unknown) => error instanceof ApiError && error.errorCode === 'CHAT_DISABLED';

export function useChatProjects() {
  return useQuery({
    queryKey: chatKeys.projects,
    queryFn: () => api.get<ChatProjects>('/chat/projects'),
    // Refused while the chat is off: asks again, so the page comes back by itself when it is on.
    refetchInterval: (q) => (isChatDisabled(q.state.error) ? CHAT_UNREAD_POLL_MS : false),
  });
}

/** Remembers the project (server side: it holds on any device). */
export function useSelectChatProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => api.put<ChatProjects>('/chat/project', { projectId }),
    onSuccess: (data) => qc.setQueryData(chatKeys.projects, data),
  });
}

/** The person's conversations (sessions) about the project, newest activity first. */
export function useChatConversations(projectId: string) {
  return useQuery({
    queryKey: chatKeys.conversations(projectId),
    queryFn: () => api.get<ChatConversations>(`/chat/projects/${projectId}/conversations`),
    // Follows the "respondendo…" and "nova resposta" marks of the other sessions.
    refetchInterval: (q) => (q.state.data?.items.some((c) => c.pending) ? CHAT_POLL_MS : false),
  });
}

/**
 * One conversation, newest page first (`pages[0]`); older pages are loaded on demand. Polled every
 * 2 s only while a question is pending. `null`: a new conversation not sent yet (nothing to read).
 */
export function useChatConversation(projectId: string, conversationId: string | null) {
  return useInfiniteQuery({
    queryKey: chatKeys.conversation(projectId, conversationId ?? ''),
    enabled: conversationId !== null,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.get<ChatConversation>(`/chat/projects/${projectId}/messages`, { conversationId, limit: PAGE, before: pageParam }),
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

/** Actions on one conversation; `null` = the new one, created by its first question. */
export function useChatActions(projectId: string, conversationId: string | null) {
  const qc = useQueryClient();
  const refresh = (id: string | null = conversationId) => {
    void qc.invalidateQueries({ queryKey: chatKeys.conversations(projectId) });
    if (id) void qc.invalidateQueries({ queryKey: chatKeys.conversation(projectId, id) });
  };
  return {
    send: useMutation({
      mutationFn: (body: { text: string; fileIds: string[] }) =>
        api.post<ChatSent>(`/chat/projects/${projectId}/messages`, conversationId ? { ...body, conversationId } : { ...body, newConversation: true }),
      onSettled: (sent) => refresh(sent?.conversationId ?? conversationId),
    }),
    retry: useMutation({
      mutationFn: (messageId: string) => api.post<ChatMessage>(`/chat/messages/${messageId}/retry`),
      onSettled: () => refresh(),
    }),
    read: useMutation({
      mutationFn: (id: string) => api.post<void>(`/chat/projects/${projectId}/read?conversationId=${encodeURIComponent(id)}`),
      onSuccess: () => {
        void qc.invalidateQueries({ queryKey: chatKeys.unread });
        void qc.invalidateQueries({ queryKey: chatKeys.conversations(projectId) });
      },
    }),
  };
}

/** Is the chat on for the person (Gestão de IA may turn it off), and the conversations with an answer not seen yet (menu mark). */
export function useChatUnread(enabled: boolean) {
  return useQuery({
    queryKey: chatKeys.unread,
    queryFn: () => api.get<{ count: number; enabled: boolean }>('/chat/unread'),
    enabled,
    refetchInterval: CHAT_UNREAD_POLL_MS,
  });
}
