import { UserRole } from '../types/cls-user';

/**
 * Capability-based permissions. Routes declare the capability they need; roles map to
 * capabilities here. Adding a role (e.g. an internal reviewer) means adding one entry below.
 *
 * Secure default: an authenticated route that declares no permission is ADMIN-only.
 */
export enum Permission {
  /** Any authenticated user (own session data). */
  SESSION = 'session',
  /** Read the partner company the user belongs to. */
  OWN_PARTNER_READ = 'partner.self.read',
  /** Work on activities assigned to the user's partner company (start, deliver, forecast). */
  ASSIGNED_WORK = 'activities.assigned.work',
  /** Approve / reject submissions (admin today; a future internal reviewer). */
  REVIEW_DECIDE = 'review.decide',
  /** Aggregated dashboards (no partner-level or file data). */
  DASHBOARDS_READ = 'dashboards.read',
  /** Weekly status report editions (read-only). */
  REPORTS_READ = 'reports.read',
  /**
   * Read what the admin reads (projects, sites, activities, files, executors, catalog, users),
   * never money nor anything secret (signup-link codes). Writes stay ADMIN-only.
   */
  OVERSIGHT_READ = 'oversight.read',
  /** Rollup Bot: ask the AI about the premises of a project the user works on. */
  AI_CHAT = 'ai.chat',
}

export const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  [UserRole.ADMIN]: new Set(Object.values(Permission)),
  [UserRole.PARTNER]: new Set([
    Permission.SESSION,
    Permission.OWN_PARTNER_READ,
    Permission.ASSIGNED_WORK,
    Permission.AI_CHAT,
  ]),
  [UserRole.PMO]: new Set([
    Permission.SESSION,
    Permission.DASHBOARDS_READ,
    Permission.REPORTS_READ,
    Permission.OVERSIGHT_READ,
  ]),
};

/** Roles that read everything the admin reads (the scoping in services treats them alike). */
export function seesAll(role: UserRole): boolean {
  return roleHas(role, Permission.OVERSIGHT_READ);
}

export function roleHas(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}
