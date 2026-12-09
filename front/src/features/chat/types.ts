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

export interface ChatConversation {
  projectId: string;
  messages: ChatMessage[];
  hasMore: boolean;
  pending: boolean;
  dailyLimit: number;
  usedToday: number;
}
