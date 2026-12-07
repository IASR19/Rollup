import { ConfigService } from '@nestjs/config';

export interface JwtSettings {
  accessSecret: string;
  refreshSecret: string;
  accessExpiresIn: string;
  refreshExpiresIn: string;
}

export function jwtSettings(config: ConfigService): JwtSettings {
  const accessSecret = config.get<string>('JWT_SECRET');
  const refreshSecret = config.get<string>('JWT_REFRESH_SECRET');
  if (!accessSecret || !refreshSecret || accessSecret.length < 32 || refreshSecret.length < 32) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be set with at least 32 characters.');
  }
  return {
    accessSecret,
    refreshSecret,
    accessExpiresIn: config.get<string>('JWT_ACCESS_EXPIRES_IN') ?? '15m',
    refreshExpiresIn: config.get<string>('JWT_REFRESH_EXPIRES_IN') ?? '7d',
  };
}
