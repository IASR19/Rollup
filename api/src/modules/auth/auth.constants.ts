export const REFRESH_COOKIE = 'rollup_refresh';
export const REFRESH_COOKIE_PATH = '/api/auth';

export interface AccessTokenPayload {
  sub: string;
  role: string;
  tv: number;
  typ: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  tv: number;
  rem: boolean;
  typ: 'refresh';
}
