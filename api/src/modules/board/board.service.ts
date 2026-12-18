import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ConflictException,
  ResourceNotFoundException,
} from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { ActivityState, BOARD_LABEL } from '../pipeline/pipeline.rules';
import {
  BoardColumnRules,
  canPut,
  canTake,
  canView,
  foldTitle,
  isSystemTitle,
  orderedKeys,
  SYSTEM_COLUMNS,
} from './board.rules';
import { BoardColumnDto } from './dto/board.dto';
import { BoardColumn, ProjectBoard } from './entities/board.entities';

/** Created columns a project may have. */
const MAX_COLUMNS = 20;

const rulesOf = (c: BoardColumn): BoardColumnRules => ({
  id: c.id,
  projectId: c.projectId,
  title: c.title,
  baseState: c.baseState as ActivityState,
  put: { roles: c.putRoles, userIds: c.putUserIds },
  view: { roles: c.viewRoles, userIds: c.viewUserIds },
  take: { roles: c.takeRoles, userIds: c.takeUserIds },
  requires: c.requires,
  fields: c.fields,
});

const entityOf = (dto: Omit<BoardColumnRules, 'id' | 'projectId'> | BoardColumnDto) => ({
  title: dto.title,
  baseState: dto.baseState,
  putRoles: dto.put.roles,
  putUserIds: dto.put.userIds,
  viewRoles: dto.view.roles,
  viewUserIds: dto.view.userIds,
  takeRoles: dto.take.roles,
  takeUserIds: dto.take.userIds,
  requires: dto.requires,
  fields: dto.fields,
});

/**
 * Each project's board: the columns the superadmin creates and the order of all of them. Moving
 * cards in and out is ActivitiesService.setColumn.
 */
@Injectable()
export class BoardService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** The created columns of some projects. */
  async columnsOf(
    projectIds: string[],
    manager: EntityManager = this.ds.manager,
  ): Promise<BoardColumnRules[]> {
    if (!projectIds.length) return [];
    const rows = await manager
      .getRepository(BoardColumn)
      .createQueryBuilder('c')
      .where('c.projectId IN (:...projectIds)', { projectIds: [...new Set(projectIds)] })
      .orderBy('c.createdAt')
      .addOrderBy('c.id')
      .getMany();
    return rows.map(rulesOf);
  }

  private async savedOrder(projectId: string, manager: EntityManager = this.ds.manager) {
    const row = await manager.getRepository(ProjectBoard).findOne({ where: { projectId } });
    return row?.columnOrder ?? [];
  }

  private async ensureProject(projectId: string, manager: EntityManager, lock = false) {
    const rows: unknown[] = await manager.query(
      `SELECT 1 FROM projects WHERE id = $1 AND deleted_at IS NULL${lock ? ' FOR UPDATE' : ''}`,
      [projectId],
    );
    if (!rows.length) throw new ResourceNotFoundException('Projeto');
  }

  /** The board as `user` sees it: the columns, in order, and what they may do in each created one. */
  async view(projectId: string, user: ClsUser) {
    await this.ensureProject(projectId, this.ds.manager);
    const custom = await this.columnsOf([projectId]);
    const byId = new Map(custom.map((c) => [c.id, c]));
    const keys = orderedKeys(await this.savedOrder(projectId), custom);
    return {
      columns: keys
        .filter((key) => !byId.has(key) || canView(byId.get(key)!, user))
        .map((key) => {
          const c = byId.get(key);
          return {
            key,
            custom: c !== undefined,
            title: c?.title ?? BOARD_LABEL[key as ActivityState],
            baseState: c?.baseState ?? (key as ActivityState),
            canPut: c !== undefined && canPut(c, user),
            canTake: c !== undefined && canTake(c, user),
            requires: c?.requires ?? [],
            fields: c?.fields ?? [],
          };
        }),
      canConfigure: user.role === UserRole.ADMIN && user.superAdmin === true,
    };
  }

  /** Everything the configuration screen edits (superadmin). */
  async config(projectId: string, manager: EntityManager = this.ds.manager) {
    await this.ensureProject(projectId, manager);
    const custom = await this.columnsOf([projectId], manager);
    const counts: { id: string; n: number }[] = await manager.query(
      `SELECT c.id, COUNT(a.id)::int AS n FROM board_columns c
         JOIN activities a ON a.board_column_id = c.id AND a.deleted_at IS NULL
        WHERE c.project_id = $1 AND c.deleted_at IS NULL
        GROUP BY c.id`,
      [projectId],
    );
    const cards = new Map(counts.map((r) => [r.id, r.n]));
    return {
      order: orderedKeys(await this.savedOrder(projectId, manager), custom),
      columns: custom.map((c) => ({
        id: c.id,
        title: c.title,
        baseState: c.baseState,
        put: c.put,
        view: c.view,
        take: c.take,
        requires: c.requires,
        fields: c.fields,
        cards: cards.get(c.id) ?? 0,
      })),
    };
  }

  private checkTitle(title: string, others: BoardColumnRules[]) {
    if (isSystemTitle(title) || others.some((c) => foldTitle(c.title) === foldTitle(title)))
      throw new ConflictException(
        CommonErrorCodes.BOARD_COLUMN_TITLE_TAKEN,
        'Já existe uma coluna com este título neste projeto.',
      );
  }

  private checkCount(n: number) {
    if (n > MAX_COLUMNS)
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        `Cada projeto pode ter até ${MAX_COLUMNS} colunas criadas.`,
      );
  }

  private checkFields(dto: BoardColumnDto) {
    for (const f of dto.fields) {
      f.options = [...new Set(f.options.map((o) => o.trim()).filter(Boolean))];
      if (f.type !== 'CHOICE') f.options = [];
      else if (f.options.length < 2)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          `O campo "${f.label}" precisa de pelo menos duas opções.`,
        );
    }
  }

  private async saveOrder(
    manager: EntityManager,
    projectId: string,
    columnOrder: string[],
    actorId: string,
  ) {
    await manager.query(
      `INSERT INTO project_boards (project_id, column_order, created_by, updated_by) VALUES ($1, $2, $3, $3)
       ON CONFLICT (project_id) DO UPDATE
          SET column_order = EXCLUDED.column_order, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [projectId, columnOrder, actorId],
    );
  }

  async create(projectId: string, dto: BoardColumnDto, user: ClsUser) {
    return withTransaction(this.ds, async (manager) => {
      await this.ensureProject(projectId, manager, true);
      const others = await this.columnsOf([projectId], manager);
      this.checkCount(others.length + 1);
      this.checkTitle(dto.title, others);
      this.checkFields(dto);
      const saved = await manager
        .getRepository(BoardColumn)
        .save({ ...entityOf(dto), projectId, createdBy: user.id });
      await this.audit.record(
        'board_column.create',
        'board_column',
        saved.id,
        { projectId, title: dto.title, baseState: dto.baseState },
        manager,
      );
      return this.config(projectId, manager);
    });
  }

  private async current(projectId: string, columnId: string, manager: EntityManager) {
    const all = await this.columnsOf([projectId], manager);
    const column = all.find((c) => c.id === columnId);
    if (!column) throw new ResourceNotFoundException('Coluna');
    return { column, others: all.filter((c) => c.id !== columnId) };
  }

  /** Its cards go back to the column of their own step. */
  private async release(manager: EntityManager, columnId: string) {
    await manager.query(`UPDATE activities SET board_column_id = NULL WHERE board_column_id = $1`, [
      columnId,
    ]);
  }

  async update(projectId: string, columnId: string, dto: BoardColumnDto, user: ClsUser) {
    return withTransaction(this.ds, async (manager) => {
      await this.ensureProject(projectId, manager, true);
      const { column, others } = await this.current(projectId, columnId, manager);
      this.checkTitle(dto.title, others);
      this.checkFields(dto);
      await manager
        .getRepository(BoardColumn)
        .save({ id: columnId, ...entityOf(dto), updatedBy: user.id });
      if (column.baseState !== dto.baseState) await this.release(manager, columnId);
      await this.audit.record(
        'board_column.update',
        'board_column',
        columnId,
        { projectId, title: dto.title, baseState: dto.baseState },
        manager,
      );
      return this.config(projectId, manager);
    });
  }

  async remove(projectId: string, columnId: string, user: ClsUser) {
    return withTransaction(this.ds, async (manager) => {
      await this.ensureProject(projectId, manager, true);
      const { column } = await this.current(projectId, columnId, manager);
      await manager.query(
        `UPDATE board_columns SET deleted_at = now(), updated_at = now(), updated_by = $2 WHERE id = $1`,
        [columnId, user.id],
      );
      await this.release(manager, columnId);
      await this.audit.record(
        'board_column.delete',
        'board_column',
        columnId,
        { projectId, title: column.title },
        manager,
      );
      return this.config(projectId, manager);
    });
  }

  async setOrder(projectId: string, keys: string[], user: ClsUser) {
    return withTransaction(this.ds, async (manager) => {
      await this.ensureProject(projectId, manager, true);
      const custom = await this.columnsOf([projectId], manager);
      const expected = [...SYSTEM_COLUMNS, ...custom.map((c) => c.id)].sort();
      if (JSON.stringify([...keys].sort()) !== JSON.stringify(expected))
        throw new ConflictException(
          CommonErrorCodes.STALE_STATE,
          'As colunas deste quadro mudaram enquanto você ordenava. Atualize a tela.',
        );
      await this.saveOrder(manager, projectId, keys, user.id);
      await this.audit.record('board.order', 'project', projectId, { keys }, manager);
      return this.config(projectId, manager);
    });
  }

  /**
   * Brings another project's board: its created columns (one with a title this project already has
   * is not repeated) and its order. Columns only this project has stay, next to their step.
   */
  async copyFrom(projectId: string, fromProjectId: string, user: ClsUser) {
    return withTransaction(this.ds, async (manager) => {
      if (projectId === fromProjectId)
        throw new BusinessException(
          CommonErrorCodes.VALIDATION_FAILED,
          'Escolha outro projeto para copiar.',
        );
      await this.ensureProject(projectId, manager, true);
      await this.ensureProject(fromProjectId, manager);
      const mine = await this.columnsOf([projectId], manager);
      const theirs = await this.columnsOf([fromProjectId], manager);
      const byTitle = new Map(mine.map((c) => [foldTitle(c.title), c.id]));
      const missing = theirs.filter((c) => !byTitle.has(foldTitle(c.title)));
      this.checkCount(mine.length + missing.length);
      for (const c of missing) {
        const saved = await manager
          .getRepository(BoardColumn)
          .save({ ...entityOf(c), projectId, createdBy: user.id });
        byTitle.set(foldTitle(c.title), saved.id);
      }
      const translate = new Map(theirs.map((c) => [c.id, byTitle.get(foldTitle(c.title))!]));
      const order = orderedKeys(await this.savedOrder(fromProjectId, manager), theirs).map(
        (k) => translate.get(k) ?? k,
      );
      const all = await this.columnsOf([projectId], manager);
      await this.saveOrder(manager, projectId, orderedKeys(order, all), user.id);
      await this.audit.record(
        'board.copy',
        'project',
        projectId,
        { fromProjectId, columns: missing.map((c) => c.title) },
        manager,
      );
      return this.config(projectId, manager);
    });
  }
}
