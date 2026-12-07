import { Body, Controller, Get, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { Permission } from '../../../common/auth/permissions';
import { ClsUser } from '../../../common/types/cls-user';
import { SignupDto } from '../../partners/dto/partner.dto';
import { PartnersService } from '../../partners/partners.service';
import {
  AcceptAccessDto,
  ChangePasswordDto,
  ConfirmPasswordChangeDto,
} from '../../users/dto/user.dto';
import { REFRESH_COOKIE } from '../auth.constants';
import { clearSessionCookies, setSessionCookies } from '../auth.cookies';
import { CurrentUser, RequirePermissions } from '../decorators/permissions.decorator';
import { AllowPendingPassword, Public } from '../decorators/public.decorator';
import { LoginDto, SessionResponseDto } from '../dto/auth.dto';
import { AuthService } from '../services/auth.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly partners: PartnersService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const session = await this.auth.login(dto.email, dto.password, dto.remember ?? false);
    setSessionCookies(res, session.refreshToken, session.remember);
    return { accessToken: session.accessToken, user: session.user };
  }

  /** Cookie-authenticated: protected by the CSRF double-submit check. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    try {
      const session = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]);
      setSessionCookies(res, session.refreshToken, session.remember);
      return { accessToken: session.accessToken, user: session.user };
    } catch (error) {
      clearSessionCookies(res);
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    // Revokes server-side: a copied refresh cookie stops working after logout.
    await this.auth.revoke(req.cookies?.[REFRESH_COOKIE]);
    clearSessionCookies(res);
  }

  /** Public: who an access link (invitation / new password) belongs to. */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('access/:token')
  describeAccess(@Param('token') token: string) {
    return this.auth.describeAccessLink(token);
  }

  /** Public: defines the password through a single-use link and opens the session. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('access/accept')
  @HttpCode(200)
  async acceptAccess(
    @Body() dto: AcceptAccessDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const session = await this.auth.acceptAccessLink(dto.token, dto.password);
    setSessionCookies(res, session.refreshToken, session.remember);
    return { accessToken: session.accessToken, user: session.user };
  }

  /** Public: what a shared sign-up link offers (company name and deadline). */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('signup/:token')
  describeSignup(@Param('token') token: string) {
    return this.partners.describeSignupLink(token);
  }

  /**
   * Public: an executor signs up through a shared link and is signed in. A group may sign up at
   * once from the same network, so the per-IP limit is generous; the link's own limit and expiry
   * are the real bound.
   */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('signup')
  @HttpCode(200)
  async signup(
    @Body() dto: SignupDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const userId = await this.partners.signup(dto);
    const session = await this.auth.openSession(userId);
    setSessionCookies(res, session.refreshToken, session.remember);
    return { accessToken: session.accessToken, user: session.user };
  }

  /** Own password change, step 1 (every role): e-mails a confirmation code. */
  @ApiBearerAuth()
  @RequirePermissions(Permission.SESSION)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password/code')
  @HttpCode(200)
  requestPasswordCode(@CurrentUser() user: ClsUser) {
    return this.auth.requestPasswordCode(user.id);
  }

  /** Own password change, step 2: the e-mailed code confirms it. Other sessions end. */
  @ApiBearerAuth()
  @RequirePermissions(Permission.SESSION)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('password/confirm')
  @HttpCode(200)
  async confirmPasswordChange(
    @Body() dto: ConfirmPasswordChangeDto,
    @CurrentUser() user: ClsUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const session = await this.auth.confirmPasswordChange(
      user.id,
      dto.code,
      dto.newPassword,
      req.cookies?.[REFRESH_COOKIE],
    );
    setSessionCookies(res, session.refreshToken, session.remember);
    return { accessToken: session.accessToken, user: session.user };
  }

  /** First access: the temporary password is replaced by the person's own. */
  @ApiBearerAuth()
  @RequirePermissions(Permission.SESSION)
  @AllowPendingPassword()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('password')
  @HttpCode(200)
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: ClsUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const session = await this.auth.changePassword(
      user.id,
      dto.currentPassword,
      dto.newPassword,
      req.cookies?.[REFRESH_COOKIE],
    );
    setSessionCookies(res, session.refreshToken, session.remember);
    return { accessToken: session.accessToken, user: session.user };
  }

  @ApiBearerAuth()
  @RequirePermissions(Permission.SESSION)
  @AllowPendingPassword()
  @Get('me')
  me(@CurrentUser() user: ClsUser) {
    return this.auth.me(user.id);
  }

  /** The guided tour was shown (started or skipped): it stops opening by itself. Own account only. */
  @ApiBearerAuth()
  @RequirePermissions(Permission.SESSION)
  @Post('tutorial')
  @HttpCode(200)
  markTutorialSeen(@CurrentUser() user: ClsUser) {
    return this.auth.markTutorialSeen(user.id);
  }
}
