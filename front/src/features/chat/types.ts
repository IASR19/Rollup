/** Rollup Bot (API: /chat). */

export interface ChatProject {
  id: string;
  name: string;
  /** Ready premises files of the project. */
  premises: number;
}

export interface ChatProjects {
  projects: ChatProject[];
  /** The project remembered for the person (null: none yet, or no longer accessible). */
  selectedProjectId: string | null;
}

export interface ChatAttachment {
  id: string;
  name: string;
  extension: string;
  sizeBytes: number;
}

export type ChatStatus = 'QUEUED' | 'PROCESSING' | 'DONE' | 'FAILED';

export interface ChatMessage {
  id: string;
  role: 'USER' | 'BOT';
  text: string;
  /** USER only: the state of its answer. */
  status: ChatStatus | null;
  errorCode: string | null;
  createdAt: string;
  finishedAt: string | null;
  attachments: ChatAttachment[];
}

/** A question just sent and the conversation it went into. */
export type ChatSent = ChatMessage & { conversationId: string };

/** One conversation (session) in the project's list. */
export interface ChatConversationSummary {
  id: string;
  /** The first question (or its first file). */
  title: string;
  createdAt: string;
  lastMessageAt: string;
  pending: boolean;
  unread: boolean;
}

/** The session list and the person's daily limit (a conversation not sent yet has no page to carry it). */
export interface ChatConversations {
  items: ChatConversationSummary[];
  dailyLimit: number;
  usedToday: number;
}

export interface ChatConversation {
  projectId: string;
  /** The conversation shown (null: none yet about this project). */
  conversationId: string | null;
  messages: ChatMessage[];
  hasMore: boolean;
  pending: boolean;
  dailyLimit: number;
  usedToday: number;
}
