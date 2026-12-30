import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { ClsUser, UserRole } from '../../common/types/cls-user';
import { NotificationsService } from '../notifications/notifications.service';
import { confidentialText } from '../pmo/pmo.rules';
import { isEarlierStepSql } from './activity.sql';
import { ActivityComment } from './entities/activity.entities';

/** The task being discussed, already checked against the user's reach by the caller. */
export interface CommentTask {
  id: string;
  site_code: string;
  deliverable_name: string;
  partner_id: string | null;
  partner_name: string | null;
  revision: number;
  confidential: boolean;
  client_name: string;
}

interface CommentRow {
  id: string;
  kind: 'COMMENT' | 'DELIVERY';
  body: string;
  revision: number;
  created_at: Date;
  step_id: string;
  step_name: string;
  user_id: string | null;
  user_name: string | null;
  user_role: UserRole | null;
  user_partner_id: string | null;
  user_partner_name: string | null;
}

/** Longest piece of a comment quoted in the bell. */
const QUOTE_MAX = 300;

/**
 * Discussion of a task: comments of the executor and of the admins, and the notes left on each
 * delivery (kept on the delivery event). Like the files, what is said on a step reaches the later
 * steps of the site, never the earlier ones.
 */
@Injectable()
export class ActivityCommentsService {
  constructor(private readonly notifications: NotificationsService) {}

  /** The task's own messages and those of the earlier steps of its site, oldest first. */
  async list(manager: EntityManager, task: CommentTask, user: ClsUser) {
    const rows: CommentRow[] = await manager.query(
      `WITH steps AS (
         SELECT src.id, dt.name
           FROM activities own
           JOIN activities src ON src.id = own.id OR ${isEarlierStepSql('src', 'own')}
           JOIN deliverable_types dt ON dt.id = src.deliverable_type_id
          WHERE own.id = $1
       ), messages AS (
         SELECT c.id, 'COMMENT' AS kind, c.body, c.revision, c.created_at, c.created_by, c.activity_id
           FROM activity_comments c WHERE c.activity_id IN (SELECT id FROM steps)
         UNION ALL
         SELECT e.id, 'DELIVERY', e.data->>'note', e.revision, e.created_at, e.created_by, e.activity_id
           FROM activity_events e
          WHERE e.activity_id IN (SELECT id FROM steps)
            AND e.kind = 'STATE' AND e.action = 'DELIVER' AND e.data->>'note' IS NOT NULL
       )
       SELECT m.id, m.kind, m.body, m.revision, m.created_at, st.id AS step_id, st.name AS step_name,
              u.id AS user_id, u.name AS user_name, u.role::text AS user_role,
              u.partner_id AS user_partner_id, p.name AS user_partner_name
         FROM messages m
         JOIN steps st ON st.id = m.activity_id
         LEFT JOIN users u ON u.id = m.created_by
         LEFT JOIN partners p ON p.id = u.partner_id
        ORDER BY m.created_at, m.id`,
      [task.id],
    );
    const partnerView = user.role === UserRole.PARTNER;
    return rows.map((r) => ({
      id: r.id,
      /** DELIVERY: the note left when delivering. */
      kind: r.kind,
      text: partnerView ? this.forPartner(r.body, task) : r.body,
      revision: r.revision,
      createdAt: r.created_at,
      step: { id: r.step_id, name: r.step_name },
      author: this.authorOf(r, user),
      /** Executor company of the author (null: the Rollup team). */
      company: r.user_role === UserRole.PARTNER ? r.user_partner_name : null,
      mine: r.user_id === user.id,
    }));
  }

  /** Writes a comment; the other side (executor or admins) is told in the bell. */
  async add(manager: EntityManager, task: CommentTask, text: string, user: ClsUser) {
    const comment = await manager.getRepository(ActivityComment).save({
      activityId: task.id,
      revision: task.revision,
      body: text,
      createdBy: user.id,
    });
    const title = `Novo comentário: ${task.site_code} · ${task.deliverable_name}`;
    const quote = (t: string) => (t.length > QUOTE_MAX ? `${t.slice(0, QUOTE_MAX)}…` : t);
    if (user.role === UserRole.PARTNER)
      await this.notifications.notifyAdmins(manager, {
        kind: 'COMMENT',
        title,
        body: `${task.partner_name ?? user.name}: ${quote(text)}`,
        link: `/admin/atividades/${task.id}`,
      });
    else
      await this.notifications.notifyPartner(manager, task.partner_id, {
        kind: 'COMMENT',
        title,
        body: `Equipe Rollup: ${quote(this.forPartner(text, task))}`,
        link: `/parceiro/atividades/${task.id}`,
      });
    return comment.id;
  }

  /** An executor sees the team as one, and another company by its name only. */
  private authorOf(r: CommentRow, user: ClsUser): string {
    if (!r.user_name) return 'Usuário removido';
    if (user.role !== UserRole.PARTNER) return r.user_name;
    if (r.user_role !== UserRole.PARTNER) return 'Equipe Rollup';
    return r.user_partner_id === user.partnerId
      ? r.user_name
      : (r.user_partner_name ?? 'Outro executor');
  }

  /** Confidential project: the client's name never reaches the executor. */
  private forPartner(text: string, task: Pick<CommentTask, 'confidential' | 'client_name'>) {
    return task.confidential ? (confidentialText(text, task.client_name) ?? '') : text;
  }
}
