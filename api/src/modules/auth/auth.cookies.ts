import { randomBytes } from 'crypto';
import type { Response } from 'express';

import { CSRF_COOKIE } from '../../common/middleware/csrf.middleware';
import { REFRESH_COOKIE, REFRESH_COOKIE_PATH } from './auth.constants';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function secure() {
  return process.env.NODE_ENV === 'production';
}

export function setSessionCookies(res: Response, refreshToken: string, remember: boolean): string {
  const csrf = randomBytes(24).toString('base64url');
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: secure(),
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    ...(remember ? { maxAge: SEVEN_DAYS_MS } : {}),
  });
  res.cookie(CSRF_COOKIE, csrf, {
    httpOnly: false,
    secure: secure(),
    sameSite: 'strict',
    path: '/',
    ...(remember ? { maxAge: SEVEN_DAYS_MS } : {}),
  });
  return csrf;
}

export function clearSessionCookies(res: Response) {
  res.clearCookie(REFRESH_COOKIE, {
    path: REFRESH_COOKIE_PATH,
    secure: secure(),
    sameSite: 'strict',
    httpOnly: true,
  });
  res.clearCookie(CSRF_COOKIE, { path: '/', secure: secure(), sameSite: 'strict' });
}
