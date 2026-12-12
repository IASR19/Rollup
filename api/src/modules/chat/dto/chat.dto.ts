import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { CHAT_MAX_ATTACHMENTS, CHAT_TEXT_MAX } from '../chat.rules';

export class SelectChatProjectDto {
  @IsUUID()
  projectId: string;
}

export class SendChatMessageDto {
  @IsOptional()
  @IsString()
  @MaxLength(CHAT_TEXT_MAX)
  text?: string;

  /** Files uploaded beforehand (purpose CHAT_ATTACHMENT) for this project. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CHAT_MAX_ATTACHMENTS)
  @IsUUID('all', { each: true })
  fileIds?: string[];

  /** The conversation to continue. Left out: the most recent one (or a new one if none). */
  @IsOptional()
  @IsUUID()
  conversationId?: string;

  /** Starts a new conversation, without the history of the others ("Nova conversa"). */
  @IsOptional()
  @IsBoolean()
  newConversation?: boolean;
}

export class ChatReadQuery {
  /** Only this conversation. Left out: every conversation of the project. */
  @IsOptional()
  @IsUUID()
  conversationId?: string;
}

export class ChatMessagesQuery {
  /** The conversation to read. Left out: the most recent one. */
  @IsOptional()
  @IsUUID()
  conversationId?: string;

  /** Older page: messages created before this instant. */
  @IsOptional()
  @IsDateString()
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export interface ChatAttachmentView {
  id: string;
  name: string;
  extension: string;
  sizeBytes: number;
}

export interface ChatMessageView {
  id: string;
  role: 'USER' | 'BOT';
  text: string;
  /** USER only: the state of its answer. */
  status: 'QUEUED' | 'PROCESSING' | 'DONE' | 'FAILED' | null;
  errorCode: string | null;
  createdAt: Date;
  finishedAt: Date | null;
  attachments: ChatAttachmentView[];
}

/** A sent question and the conversation it went into. */
export type ChatSentView = ChatMessageView & { conversationId: string };

/** One conversation (session) in the list of the project. */
export interface ChatConversationSummary {
  id: string;
  title: string;
  createdAt: Date;
  /** The newest message (the list's order). */
  lastMessageAt: Date;
  /** A question of it is waiting for its answer. */
  pending: boolean;
  /** It has an answer the owner has not seen yet. */
  unread: boolean;
}

/** The session list and the person's daily limit (shown even on a conversation not sent yet). */
export interface ChatConversationsView {
  items: ChatConversationSummary[];
  dailyLimit: number;
  usedToday: number;
}

export interface ChatConversationView {
  projectId: string;
  /** The conversation shown (null: the person has none about this project yet). */
  conversationId: string | null;
  messages: ChatMessageView[];
  /** There are older messages than the first one returned. */
  hasMore: boolean;
  /** A question of this conversation is still waiting for its answer. */
  pending: boolean;
  dailyLimit: number;
  usedToday: number;
}
