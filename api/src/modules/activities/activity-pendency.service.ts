import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException } from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { todaySaoPaulo } from '../../shared/helpers/business-days';
import { Issue, IssueOwner, IssueStatus } from '../issues/entities/issue.entity';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import {
  ActivityState,
  BOARD_LABEL,
  PAUSABLE_STATES,
  STATE_LABEL,
} from '../pipeline/pipeline.rules';
import { confidentialText } from '../pmo/pmo.rules';
import { PipelineSyncService } from '../projects/pipeline-sync.service';
import { businessDaysBetweenSql, dueDateSql, localDateSql, pushDateSql } from './activity.sql';
import { OpenPendencyDto, ResolvePendencyDto } from './dto/activity.dto';

/** The task a pendency is about, already locked by the caller. */
export interface PendencyTask {
  id: string;
  project_id: string;
  site_id: string;
  site_code: string;
  deliverable_name: string;
  partner_id: string | null;
  partner_name: string | null;
  state: ActivityState;
  revision: number;
  confidential: boolean;
  client_name: string;
}

interface PendencyRow {
  id: string;
  title: string;
  description: string | null;
  owner: IssueOwner;
  status: IssueStatus;
  raised_on: string | null;
  reported_to: string | null;
  created_at: Date;
  creator: string | null;
  creator_role: string | null;
  solved_by: string | null;
  solved_on: string | null;
  resolution: string | null;
  resolved_at: Date | null;
  resolver: string | null;
  resolver_role: string | null;
}

/**
 * Pendência: a problem that stops a task (A fazer or Em execução) until an admin registers how it
 * was solved. Meanwhile the deadline is paused: solving pushes it by the business days stopped. The
 * record is a row of `issues` with `paused_state`. Runs inside the caller's transaction.
 */
@Injectable()
export class ActivityPendencyService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly sync: PipelineSyncService,
  ) {}

  async open(
    manager: EntityManager,
    task: PendencyTask,
    dto: OpenPendencyDto,
    user: ClsUser,
    outbox: Outbox,
  ): Promise<string> {
    if (!PAUSABLE_STATES.includes(task.state))
      throw new BusinessException(
        CommonErrorCodes.TRANSITION_NOT_ALLOWED,
        `Só uma tarefa em A fazer ou Em andamento vai para Pendência; esta está em "${STATE_LABEL[task.state]}".`,
      );
    if (dto.raisedOn > todaySaoPaulo())
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'A pendência não pode ter sido levantada numa data futura.',
      );
    const issue = await manager.getRepository(Issue).save({
      projectId: task.project_id,
      siteId: task.site_id,
      activityId: task.id,
      title: dto.title,
      description: dto.description ?? null,
      owner: dto.owner,
      raisedOn: dto.raisedOn,
      reportedTo: dto.reportedTo,
      pausedState: task.state,
      createdBy: user.id,
    });
    await this.setState(manager, task, ActivityState.PENDING, 'PEND', null, user.id);
    await this.sync.syncSites(manager, [task.site_id], user.id);

    const what = `${task.site_code} · ${task.deliverable_name}`;
    if (user.role === UserRole.PARTNER)
      await this.notifications.notifyAdmins(
        manager,
        {
          kind: 'ISSUE',
          title: `Pendência levantada: ${what}`,
          body: [
            `${task.partner_name ?? 'O executor'} parou a tarefa: ${dto.title}`,
            dto.description,
            `Reportada para: ${dto.reportedTo}.`,
            'O prazo está pausado até alguém da equipe registrar a solução.',
          ]
            .filter(Boolean)
            .join('\n'),
          link: `/admin/atividades/${task.id}`,
        },
        outbox,
      );
    else
      await this.notifications.notifyPartner(
        manager,
        task.partner_id,
        {
          kind: 'ISSUE',
          title: `Tarefa em Pendência: ${what}`,
          body: `A equipe Rollup parou esta tarefa: ${this.forPartner(dto.title, task)}\nO prazo está pausado. Avisaremos quando ela puder continuar.`,
          link: `/parceiro/atividades/${task.id}`,
        },
        outbox,
      );
    return issue.id;
  }

  /** Solves the open pendency: the task goes back to where it was, with the deadlines pushed. */
  async resolve(
    manager: EntityManager,
    task: PendencyTask,
    dto: ResolvePendencyDto,
    user: ClsUser,
    outbox: Outbox,
  ): Promise<{ issueId: string; to: ActivityState; days: number }> {
    const [open]: {
      id: string;
      title: string;
      paused_state: ActivityState;
      raised_on: string | null;
      days: number;
    }[] = await manager.query(
      `SELECT i.id, i.title, i.paused_state, to_char(i.raised_on, 'YYYY-MM-DD') AS raised_on,
              ${businessDaysBetweenSql(localDateSql('i.created_at'), localDateSql('now()'))} AS days
         FROM issues i
        WHERE i.activity_id = $1 AND i.paused_state IS NOT NULL AND i.status = 'OPEN' AND i.deleted_at IS NULL
        FOR UPDATE`,
      [task.id],
    );
    if (task.state !== ActivityState.PENDING || !open)
      throw new BusinessException(
        CommonErrorCodes.TRANSITION_NOT_ALLOWED,
        'Esta tarefa não tem pendência aberta.',
      );
    if (dto.solvedOn > todaySaoPaulo())
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'A pendência não pode ter sido resolvida numa data futura.',
      );
    if (open.raised_on && dto.solvedOn < open.raised_on)
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'A data da solução não pode ser anterior à data em que a pendência foi levantada.',
      );
    await manager.getRepository(Issue).update(open.id, {
      status: IssueStatus.RESOLVED,
      resolvedAt: new Date(),
      resolvedBy: user.id,
      resolution: dto.resolution,
      solvedBy: dto.solvedBy,
      solvedOn: dto.solvedOn,
      updatedBy: user.id,
    });
    if (open.days > 0)
      await manager.query(
        `UPDATE activities a
            SET sla_due_date = ${pushDateSql('a.sla_due_date', '$2::int')},
                planned_date = ${pushDateSql('a.planned_date', '$2::int')},
                replanned_date = ${pushDateSql('a.replanned_date', '$2::int')}
          WHERE a.id = $1`,
        [task.id, open.days],
      );
    await this.setState(
      manager,
      task,
      open.paused_state,
      'UNPEND',
      { businessDays: open.days },
      user.id,
    );
    // Starts the clock of a step whose package got ready meanwhile, or takes the release back.
    await this.sync.syncSites(manager, [task.site_id], user.id);
    const [now]: { state: ActivityState; due: string | null }[] = await manager.query(
      `SELECT a.state, to_char(${dueDateSql()}, 'DD/MM/YYYY') AS due FROM activities a WHERE a.id = $1`,
      [task.id],
    );
    await this.notifications.notifyPartner(
      manager,
      task.partner_id,
      {
        kind: 'ISSUE',
        title: `Pendência resolvida: ${task.site_code} · ${task.deliverable_name}`,
        body: [
          `A pendência "${this.forPartner(open.title, task)}" foi resolvida: ${this.forPartner(dto.resolution, task)}`,
          `A tarefa voltou para "${BOARD_LABEL[now.state]}"${now.due ? `, com prazo em ${now.due}` : ''}.`,
        ].join('\n'),
        link: `/parceiro/atividades/${task.id}`,
      },
      outbox,
    );
    return { issueId: open.id, to: now.state, days: open.days };
  }

  /** `board_column_id` is kept: the card goes back to the column it was in. */
  private async setState(
    manager: EntityManager,
    task: PendencyTask,
    to: ActivityState,
    action: 'PEND' | 'UNPEND',
    data: Record<string, unknown> | null,
    actorId: string,
  ) {
    await manager.query(
      `UPDATE activities SET state = $2, updated_at = now(), updated_by = $3 WHERE id = $1`,
      [task.id, to, actorId],
    );
    await manager.query(
      `INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, from_state, to_state, revision,
                                    action, data, created_by, created_at)
       VALUES ($1, $2, $3, $4, 'STATE', $5, $6, $7, $8, $9, $10, clock_timestamp())`,
      [
        task.id,
        task.project_id,
        task.site_id,
        task.partner_id,
        task.state,
        to,
        task.revision,
        action,
        data,
        actorId,
      ],
    );
  }

  /** Confidential project: the client's name never reaches the executor. */
  private forPartner(text: string, task: Pick<PendencyTask, 'confidential' | 'client_name'>) {
    return task.confidential ? confidentialText(text, task.client_name) : text;
  }

  /** Every pendency the task had, the newest first (who, when, what, how it was solved). */
  async list(
    manager: EntityManager,
    task: Pick<PendencyTask, 'id' | 'confidential' | 'client_name'>,
    user: ClsUser,
  ) {
    const rows: PendencyRow[] = await manager.query(
      `SELECT i.id, i.title, i.description, i.owner, i.status, to_char(i.raised_on, 'YYYY-MM-DD') AS raised_on,
              i.reported_to, i.created_at, cu.name AS creator, cu.role AS creator_role,
              i.solved_by, to_char(i.solved_on, 'YYYY-MM-DD') AS solved_on, i.resolution, i.resolved_at,
              ru.name AS resolver, ru.role AS resolver_role
         FROM issues i
         LEFT JOIN users cu ON cu.id = i.created_by
         LEFT JOIN users ru ON ru.id = i.resolved_by
        WHERE i.activity_id = $1 AND i.paused_state IS NOT NULL AND i.deleted_at IS NULL
        ORDER BY i.created_at DESC, i.id`,
      [task.id],
    );
    const partnerView = user.role === UserRole.PARTNER;
    const hidden = partnerView && task.confidential;
    const text = (t: string | null) => (hidden ? confidentialText(t, task.client_name) : t);
    const person = (name: string | null, role: string | null) =>
      partnerView && role !== 'PARTNER' && name ? 'Equipe Rollup' : name;
    return rows.map((r) => ({
      id: r.id,
      open: r.status === IssueStatus.OPEN,
      title: text(r.title),
      description: text(r.description),
      owner: r.owner,
      raisedOn: r.raised_on,
      // People outside Rollup may be the client's: hidden along with the client.
      reportedTo: hidden ? null : r.reported_to,
      openedAt: r.created_at,
      openedBy: person(r.creator, r.creator_role),
      solvedBy: hidden ? null : r.solved_by,
      solvedOn: r.solved_on,
      resolution: text(r.resolution),
      resolvedAt: r.resolved_at,
      resolvedBy: person(r.resolver, r.resolver_role),
    }));
  }
}
