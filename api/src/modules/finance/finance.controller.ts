import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequirePermissions,
} from '../auth/decorators/permissions.decorator';
import { CancelPayoutDto, CloseMonthDto, MonthQuery, PayoutListQuery } from './dto/finance.dto';
import { FinanceService } from './finance.service';

/** Executor payments: prices live in the project pipeline; closings are monthly. */
@ApiTags('finance')
@ApiBearerAuth()
@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  /** The executor's own panel (money and work). */
  @Get('me')
  @RequirePermissions(Permission.ASSIGNED_WORK)
  mine(@CurrentUser() user: ClsUser) {
    return this.finance.mine(user);
  }

  /** One closing; executors only see their own. */
  @Get('payouts/:id')
  @RequirePermissions(Permission.ASSIGNED_WORK)
  payout(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: ClsUser) {
    return this.finance.payout(id, user);
  }

  @Get('summary')
  @RequireAdmin()
  summary() {
    return this.finance.summary();
  }

  @Get('payouts')
  @RequireAdmin()
  payouts(@Query() q: PayoutListQuery) {
    return this.finance.payouts(q);
  }

  @Get('closings/preview')
  @RequireAdmin()
  preview(@Query() q: MonthQuery) {
    return this.finance.preview(q.month);
  }

  @Post('closings')
  @RequireAdmin()
  close(@Body() dto: CloseMonthDto) {
    return this.finance.close(dto);
  }

  @Post('payouts/:id/cancel')
  @HttpCode(204)
  @RequireAdmin()
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelPayoutDto) {
    return this.finance.cancel(id, dto);
  }

  @Get('export')
  @RequireAdmin()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  export(@Query() q: MonthQuery) {
    return this.finance.exportMonth(q.month);
  }
}
