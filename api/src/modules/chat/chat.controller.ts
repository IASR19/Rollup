import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import { CurrentUser, RequirePermissions } from '../auth/decorators/permissions.decorator';
import { ChatService } from './chat.service';
import {
  ChatMessagesQuery,
  ChatReadQuery,
  SelectChatProjectDto,
  SendChatMessageDto,
} from './dto/chat.dto';

/** Rollup Bot (admins and executors). Every route only reaches the caller's own conversations. */
@ApiTags('chat')
@ApiBearerAuth()
@Controller('chat')
@RequirePermissions(Permission.AI_CHAT)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('projects')
  projects(@CurrentUser() user: ClsUser) {
    return this.chat.projects(user);
  }

  /** The project the chat opens on next time. */
  @Put('project')
  selectProject(@Body() dto: SelectChatProjectDto, @CurrentUser() user: ClsUser) {
    return this.chat.selectProject(user, dto.projectId);
  }

  /** The person's conversations (sessions) about the project, newest activity first. */
  @Get('projects/:projectId/conversations')
  conversations(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: ClsUser,
  ) {
    return this.chat.conversations(user, projectId);
  }

  @Get('projects/:projectId/messages')
  messages(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() q: ChatMessagesQuery,
    @CurrentUser() user: ClsUser,
  ) {
    return this.chat.messages(user, projectId, q);
  }

  @Post('projects/:projectId/messages')
  send(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: SendChatMessageDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.chat.send(user, projectId, dto);
  }

  @Post('projects/:projectId/read')
  @HttpCode(204)
  async read(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query() q: ChatReadQuery,
    @CurrentUser() user: ClsUser,
  ) {
    await this.chat.markRead(user, projectId, q.conversationId);
  }

  @Post('messages/:id/retry')
  @HttpCode(200)
  retry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.chat.retry(user, id);
  }

  @Get('unread')
  unread(@CurrentUser() user: ClsUser) {
    return this.chat.unread(user);
  }
}
