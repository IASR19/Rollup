import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import { CurrentUser, RequirePermissions } from '../auth/decorators/permissions.decorator';
import { MarkReadDto, NotificationListQuery } from './dto/notification.dto';
import { NotificationsService } from './notifications.service';

/** The bell: every user only reaches their own notifications. */
@ApiTags('notifications')
@ApiBearerAuth()
@RequirePermissions(Permission.SESSION)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Query() q: NotificationListQuery, @CurrentUser() user: ClsUser) {
    return this.notifications.list(user, q.unread ?? false);
  }

  @Post('read')
  @HttpCode(200)
  read(@Body() dto: MarkReadDto, @CurrentUser() user: ClsUser) {
    return this.notifications.markRead(user, dto.ids ?? 'all');
  }
}
