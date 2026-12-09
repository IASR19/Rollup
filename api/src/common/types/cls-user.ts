import { ClsStore } from 'nestjs-cls';

/**
 * Platform roles. The client (operator) never has a user.
 * A future internal reviewer role is planned: add it here and map its permissions in
 * `common/auth/permissions.ts` — no route changes are needed (routes check permissions, not roles).
 */
export enum UserRole {
  ADMIN = 'ADMIN',
  PARTNER = 'PARTNER',
  PMO = 'PMO',
}

export interface ClsUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  /** Partner company of a PARTNER user; always null for the other roles. */
  partnerId: string | null;
  /** An ADMIN flagged as superadmin: manages the AI and creates projects (`@RequireSuperAdmin()`). */
  superAdmin?: boolean;
  /** Temporary password: only the session routes marked with @AllowPendingPassword() work. */
  mustChangePassword?: boolean;
}

export interface AppClsStore extends ClsStore {
  user?: ClsUser;
}
