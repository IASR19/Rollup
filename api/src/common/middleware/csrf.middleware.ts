import { HttpStatus, Injectable, NestMiddleware } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

import { CommonErrorCodes } from '../constants/error-codes';
import { AppException } from '../exceptions';

export const CSRF_COOKIE = 'rollup_csrf';
export const CSRF_HEADER = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Double-submit CSRF check for every state-changing request made by the internal app.
 * Public visitor routes (/public/*), login, sign-up and the cron endpoint are exempt: they don't rely on
 * ambient cookies for authorization.
 */
@Injectable()
export class CsrfMiddleware implements NestMiddleware {
  private readonly exempt = [
    /\/public\//,
    /\/auth\/login$/,
    /\/auth\/access\/accept$/,
    /\/auth\/signup$/,
    /\/cron\//,
    /\/health$/,
    // Dev-only local storage: authorized by a short-lived HMAC token in the URL, like an S3 presigned URL.
    /\/storage\/local\//,
  ];

  use(req: Request, _res: Response, next: NextFunction) {
    if (SAFE_METHODS.has(req.method)) return next();
    const path = req.originalUrl.split('?')[0];
    if (this.exempt.some((re) => re.test(path))) return next();

    const cookie = req.cookies?.[CSRF_COOKIE] as string | undefined;
    const header = req.header(CSRF_HEADER);
    if (!cookie || !header || cookie.length !== header.length) return next(this.error());
    if (!timingSafeEqual(Buffer.from(cookie), Buffer.from(header))) return next(this.error());
    next();
  }

  private error() {
    return new AppException(
      HttpStatus.FORBIDDEN,
      CommonErrorCodes.CSRF_INVALID,
      'Sessão inválida. Recarregue a página.',
    );
  }
}
