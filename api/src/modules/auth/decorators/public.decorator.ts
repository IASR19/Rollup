import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Bypasses JWT authentication (public visitor routes, login, health). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
