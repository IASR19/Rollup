import type { Role } from '@/shared/api/client';

export type PartnerKind = 'COMPANY' | 'INDIVIDUAL';
export type UserStatus = 'PENDING' | 'ACTIVE' | 'LOCKED' | 'INACTIVE';

export interface PartnerRow {
  id: string;
  name: string;
  kind: PartnerKind;
  document: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  active: boolean;
  userCount: number;
  createdAt: string;
}

export interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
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

export const PARTNER_KIND_LABEL: Record<PartnerKind, string> = {
  COMPANY: 'Empresa',
  INDIVIDUAL: 'Profissional PJ',
};

export function formatDocument(doc: string | null): string {
  if (!doc) return '—';
  if (doc.length === 14) return doc.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (doc.length === 11) return doc.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return doc;
}
