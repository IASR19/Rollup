import type { Role } from '@/shared/api/client';

export type UserStatus = 'PENDING' | 'ACTIVE' | 'LOCKED' | 'INACTIVE' | 'TEMPORARY';

/** Executor: the person activities are assigned to (PARTNER role), optionally linked to a company. */
export interface PartnerRow {
  id: string;
  name: string;
  document: string | null;
  company: { id: string; name: string; document: string | null } | null;
  contactPhone: string | null;
  notes: string | null;
  active: boolean;
  login: { userId: string; email: string; status: UserStatus; lastLoginAt: string | null } | null;
  createdAt: string;
  /** Projects the executor can open: linked by the admin, and the ones they have a task in. */
  projects: { linked: ExecutorProject[]; viaTasks: ExecutorProject[] };
}

export interface ExecutorProject {
  id: string;
  name: string;
  active: boolean;
}

export interface CompanyRow {
  id: string;
  name: string;
  document: string | null;
  notes: string | null;
  active: boolean;
  executors: number;
}

/** What an admin receives, in the bell and by e-mail. */
export interface AdminNotifications {
  deliveries: boolean;
  dailyReport: boolean;
  weeklyReport: boolean;
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** An admin flagged as superadmin (AI and project creation); only superadmins change this account. */
  superAdmin: boolean;
  /** Admins only (null for the other roles). */
  notifications: AdminNotifications | null;
  partner: { id: string; name: string } | null;
  active: boolean;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface UsersResponse {
  items: UserRow[];
  summary: { admins: number; partners: number; pmo: number; pending: number };
}

export interface AccessLink {
  url: string;
  expiresAt: string;
  emailSent: boolean;
}

export function formatDocument(doc: string | null): string {
  if (!doc) return '—';
  if (doc.length === 14) return doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (doc.length === 11) return doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return doc;
}
