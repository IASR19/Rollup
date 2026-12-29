import { HttpStatus } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { Permission, roleHas } from '../../common/auth/permissions';
import { CommonErrorCodes } from '../../common/constants/error-codes';
import { AppException } from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { partnerSeesProjectSql } from '../projects/project-access';

export interface ChatProject {
  id: string;
  name: string;
  premises: number;
}

/** Who has the Rollup Bot (Gestão de IA). Superadmins always do. */
export const CHAT_AUDIENCES = ['EVERYONE', 'ADMINS', 'SUPERADMINS'] as const;
export type ChatAudience = (typeof CHAT_AUDIENCES)[number];

/** Is the chat on for this person? */
export async function chatEnabledFor(manager: EntityManager, user: ClsUser): Promise<boolean> {
  if (user.role === UserRole.ADMIN && user.superAdmin) return true;
  const rows: { ai_chat_enabled: boolean; ai_chat_partners: boolean }[] = await manager.query(
    `SELECT ai_chat_enabled, ai_chat_partners FROM app_settings WHERE id = 1`,
  );
  if (!rows.length) return true;
  return rows[0].ai_chat_enabled && (user.role === UserRole.ADMIN || rows[0].ai_chat_partners);
}

/** Refuses (CHAT_DISABLED) while the chat is off for the person. */
export async function assertChatEnabled(manager: EntityManager, user: ClsUser): Promise<void> {
  if (await chatEnabledFor(manager, user)) return;
  throw new AppException(
    HttpStatus.FORBIDDEN,
    CommonErrorCodes.CHAT_DISABLED,
    'O chat com IA está desabilitado no momento.',
  );
}

/**
 * Projects a person may talk to the Rollup Bot about: active, with ready premises; an executor
 * only those where they have a task or the admin linked them. Refuses while the
 * chat is off for the person: reading, asking and attaching all come through here. Kept free of services so the files module can use it.
 */
export async function chatProjects(
  manager: EntityManager,
  user: ClsUser,
  onlyId?: string,
): Promise<ChatProject[]> {
  if (!roleHas(user.role, Permission.AI_CHAT)) return [];
  await assertChatEnabled(manager, user);
  const params: unknown[] = [];
  const where = ['p.deleted_at IS NULL', 'p.active = true'];
  if (user.role === UserRole.PARTNER) {
    if (!user.partnerId) return [];
    where.push(partnerSeesProjectSql('p.id', `$${params.push(user.partnerId)}`));
  }
  if (onlyId) where.push(`p.id = $${params.push(onlyId)}`);
  const rows: { id: string; name: string; premises: number }[] = await manager.query(
    `SELECT p.id, p.name, count(f.id)::int AS premises
       FROM projects p
       JOIN files f ON f.project_id = p.id AND f.kind = 'PREMISES' AND f.status = 'READY'
                   AND f.deleted_at IS NULL
      WHERE ${where.join(' AND ')}
      GROUP BY p.id, p.name
      ORDER BY p.name`,
    params,
  );
  return rows;
}

export async function chatProjectAccessible(
  manager: EntityManager,
  user: ClsUser,
  projectId: string,
): Promise<boolean> {
  return (await chatProjects(manager, user, projectId)).length > 0;
}
