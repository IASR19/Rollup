import { EntityManager } from 'typeorm';

import { Permission, roleHas } from '../../common/auth/permissions';
import { ClsUser, UserRole } from '../../common/types/cls-user';

export interface ChatProject {
  id: string;
  name: string;
  premises: number;
}

/**
 * Projects a person may talk to the Rollup Bot about: active, with ready premises; an executor
 * only those where its company has a task. Kept free of services so the files module can use it.
 */
export async function chatProjects(
  manager: EntityManager,
  user: ClsUser,
  onlyId?: string,
): Promise<ChatProject[]> {
  if (!roleHas(user.role, Permission.AI_CHAT)) return [];
  const params: unknown[] = [];
  const where = ['p.deleted_at IS NULL', 'p.active = true'];
  if (user.role === UserRole.PARTNER) {
    if (!user.partnerId) return [];
    where.push(
      `EXISTS (SELECT 1 FROM activities a WHERE a.project_id = p.id AND a.deleted_at IS NULL
                  AND a.partner_id = $${params.push(user.partnerId)})`,
    );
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
