import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

import { Permission } from '../../../common/auth/permissions';
import { ClsUser } from '../../../common/types/cls-user';

export const PERMISSIONS_KEY = 'permissions';

/**
 * Grants the route to every role holding ANY of the given permissions (a read route can serve
 * the executor's own work and the oversight roles alike; the service scopes what each one sees).
 * Secure default: an authenticated route WITHOUT this decorator is ADMIN-only.
 */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/** Explicit ADMIN-only marker (same as no decorator; documents intent). */
export const RequireAdmin = () => SetMetadata(PERMISSIONS_KEY, null);

export const SUPER_ADMIN_KEY = 'superAdmin';

/**
 * Only a superadmin (an ADMIN flagged `is_super_admin`): the AI management and the creation
 * of projects. Checked on top of the route's permissions, so other admins get 403.
 */
export const RequireSuperAdmin = () => SetMetadata(SUPER_ADMIN_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ClsUser => {
    return ctx.switchToHttp().getRequest<{ user: ClsUser }>().user;
  },
);
