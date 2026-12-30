import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequirePermissions,
} from '../auth/decorators/permissions.decorator';
import { AiReviewsService } from './ai-reviews.service';
import { RequestAiReviewDto, WaiveAiReviewDto } from './dto/ai-review.dto';

/**
 * AI pre-review of a task. The service scopes every call: an executor only reaches its own
 * company's tasks (404 otherwise) and only the executor receives the findings.
 */
@ApiTags('ai-reviews')
@ApiBearerAuth()
@Controller('activities/:id/ai-review')
export class AiReviewsController {
  constructor(private readonly aiReviews: AiReviewsService) {}

  @Get()
  @RequirePermissions(Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.aiReviews.view(id, user);
  }

  /** The executor (or the admin on its behalf) asks for the analysis: once per task. */
  @Post()
  @RequirePermissions(Permission.ASSIGNED_WORK)
  request(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestAiReviewDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.aiReviews.request(id, user, dto?.note ?? null);
  }

  /** Admin: a failed analysis goes back to the queue. */
  @Post('retry')
  @HttpCode(200)
  @RequireAdmin()
  retry(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.aiReviews.retry(id, user);
  }

  /** Admin: releases the delivery without the pre-review (reason required). */
  @Post('waive')
  @HttpCode(200)
  @RequireAdmin()
  waive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WaiveAiReviewDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.aiReviews.waive(id, dto, user);
  }
}
