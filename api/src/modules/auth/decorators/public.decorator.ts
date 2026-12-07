import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Bypasses JWT authentication (public visitor routes, login, health). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ALLOW_PENDING_PASSWORD_KEY = 'allowPendingPassword';

/**
 * The route also works while the user still has a temporary password (session data and the
 * password change itself). Every other route answers 403 PASSWORD_CHANGE_REQUIRED until then.
 */
export const AllowPendingPassword = () => SetMetadata(ALLOW_PENDING_PASSWORD_KEY, true);
