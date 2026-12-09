import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
}

export class ChatMessagesQuery {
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

export interface ChatConversationView {
  projectId: string;
  messages: ChatMessageView[];
  /** There are older messages than the first one returned. */
  hasMore: boolean;
  /** A question of this conversation is still waiting for its answer. */
  pending: boolean;
  dailyLimit: number;
  usedToday: number;
}
