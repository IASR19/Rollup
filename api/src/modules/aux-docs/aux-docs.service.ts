import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { seesAll } from '../../common/auth/permissions';
import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  ConflictException,
  ResourceNotFoundException,
  UnauthorizedOperationException,
} from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { isUniqueViolation, withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { partnerSeesProjectSql } from '../projects/project-access';
import { CreateAuxFolderDto, EnsureAuxPathDto, RenameAuxFolderDto } from './dto/aux-docs.dto';
import { AuxFolder } from './entities/aux-folder.entity';

/** Ready auxiliary documents (the filter every query here repeats). */
const READY_DOC = `x.kind = 'AUX_DOC' AND x.status = 'READY' AND x.deleted_at IS NULL`;

/** Who executors see as the author of what the admin uploaded (same as the other file lists). */
const TEAM = 'Equipe Rollup';

interface ProjectRow {
  id: string;
  name: string;
  nickname: string;
  confidential: boolean;
  active: boolean;
}

/**
 * "Docs auxiliares": folders and files of a project (templates, premises) the admin uploads and
 * everyone who may look at the project downloads. Admin and PMO see every project; an executor
 * only the active projects they have a task in or were linked to. The executor's tasks are not
 * part of this: they still see only their own.
 */
@Injectable()
export class AuxDocsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
  ) {}

  private projectName(p: ProjectRow, user: ClsUser) {
    return user.role === UserRole.PARTNER && p.confidential ? p.nickname : p.name;
  }

  /** Projects the user may open here, with how many documents each has and when they last changed. */
  async projects(user: ClsUser) {
    const params: unknown[] = [];
    const where = ['p.deleted_at IS NULL'];
    if (!seesAll(user.role)) {
      if (user.role !== UserRole.PARTNER || !user.partnerId) return { items: [] };
      where.push(
        'p.active = true',
        partnerSeesProjectSql('p.id', `$${params.push(user.partnerId)}`),
      );
    }
    const rows: (ProjectRow & { files: number; updated_at: Date | null })[] = await this.ds.query(
      `SELECT p.id, p.name, p.nickname, p.confidential, p.active,
              count(x.id)::int AS files, max(x.uploaded_at) AS updated_at
         FROM projects p
         LEFT JOIN files x ON x.project_id = p.id AND ${READY_DOC}
        WHERE ${where.join(' AND ')}
        GROUP BY p.id
        ORDER BY p.active DESC, p.name`,
      params,
    );
    return {
      items: rows.map((r) => ({
        id: r.id,
        name: this.projectName(r, user),
        active: r.active,
        files: r.files,
        updatedAt: r.updated_at,
      })),
    };
  }

  /** The project as this user may see it, or 404 (same answer for "missing" and "not yours"). */
  private async project(
    user: ClsUser,
    projectId: string,
    manager: EntityManager = this.ds.manager,
  ) {
    const params: unknown[] = [projectId];
    const where = ['p.id = $1', 'p.deleted_at IS NULL'];
    if (!seesAll(user.role)) {
      if (user.role !== UserRole.PARTNER || !user.partnerId)
        throw new ResourceNotFoundException('Projeto');
      where.push(
        'p.active = true',
        partnerSeesProjectSql('p.id', `$${params.push(user.partnerId)}`),
      );
    }
    const rows: ProjectRow[] = await manager.query(
      `SELECT p.id, p.name, p.nickname, p.confidential, p.active FROM projects p
        WHERE ${where.join(' AND ')}`,
      params,
    );
    if (!rows.length) throw new ResourceNotFoundException('Projeto');
    return rows[0];
  }

  /** A live folder of the project, or 404. */
  private async folderOf(manager: EntityManager, projectId: string, folderId: string) {
    const rows: { id: string; name: string; parent_id: string | null }[] = await manager.query(
      `SELECT id, name, parent_id FROM aux_folders
        WHERE id = $1 AND project_id = $2 AND deleted_at IS NULL`,
      [folderId, projectId],
    );
    if (!rows.length) throw new ResourceNotFoundException('Pasta');
    return rows[0];
  }

  private assertAdmin(user: ClsUser) {
    if (user.role !== UserRole.ADMIN)
      throw new UnauthorizedOperationException('Só o administrador organiza os docs auxiliares.');
  }

  private nameTaken(name: string) {
    return new ConflictException(
      CommonErrorCodes.AUX_FOLDER_NAME_TAKEN,
      `Já existe uma pasta "${name}" aqui.`,
    );
  }

  /** Live sibling with the same name, any case (null = none). */
  private async sibling(
    manager: EntityManager,
    projectId: string,
    parentId: string | null,
    name: string,
    exceptId?: string,
  ) {
    const rows: { id: string }[] = await manager.query(
      `SELECT id FROM aux_folders
        WHERE project_id = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid AND deleted_at IS NULL
          AND lower(name) = lower($3) AND id IS DISTINCT FROM $4::uuid
        LIMIT 1`,
      [projectId, parentId, name, exceptId ?? null],
    );
    return rows[0]?.id ?? null;
  }

  /**
   * One folder (or the project's root): the way back up, its subfolders (with how many documents
   * they hold, all levels, and their last change) and its files (with who sent each one, when).
   */
  async folder(user: ClsUser, projectId: string, folderId: string | null) {
    const project = await this.project(user, projectId);
    const partnerViewer = user.role === UserRole.PARTNER;
    let path: { id: string; name: string }[] = [];
    if (folderId) {
      await this.folderOf(this.ds.manager, projectId, folderId);
      // Ancestors first: the breadcrumb, root to here.
      path = await this.ds.query(
        `WITH RECURSIVE up AS (
           SELECT id, name, parent_id, 0 AS depth FROM aux_folders WHERE id = $1
           UNION ALL
           SELECT f.id, f.name, f.parent_id, up.depth + 1 FROM aux_folders f JOIN up ON f.id = up.parent_id
         )
         SELECT id, name FROM up ORDER BY depth DESC`,
        [folderId],
      );
    }
    const folders: {
      id: string;
      name: string;
      folders: number;
      files: number;
      updated_at: Date;
      updated_by: string | null;
      updated_by_role: string | null;
    }[] = await this.ds.query(
      `WITH RECURSIVE tree AS (
         SELECT id AS top, id FROM aux_folders
          WHERE project_id = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid AND deleted_at IS NULL
         UNION ALL
         SELECT t.top, c.id FROM aux_folders c JOIN tree t ON c.parent_id = t.id WHERE c.deleted_at IS NULL
       )
       SELECT f.id, f.name,
              (SELECT count(*)::int FROM aux_folders c WHERE c.parent_id = f.id AND c.deleted_at IS NULL) AS folders,
              (SELECT count(*)::int FROM tree t JOIN files x ON x.aux_folder_id = t.id AND ${READY_DOC}
                WHERE t.top = f.id) AS files,
              CASE WHEN last.at > f.updated_at THEN last.at ELSE f.updated_at END AS updated_at,
              u.name AS updated_by, u.role AS updated_by_role
         FROM aux_folders f
         LEFT JOIN LATERAL (
           SELECT x.uploaded_at AS at, x.created_by AS by FROM tree t
             JOIN files x ON x.aux_folder_id = t.id AND ${READY_DOC}
            WHERE t.top = f.id ORDER BY x.uploaded_at DESC LIMIT 1
         ) last ON true
         LEFT JOIN users u ON u.id = CASE WHEN last.at > f.updated_at THEN last.by ELSE COALESCE(f.updated_by, f.created_by) END
        WHERE f.project_id = $1 AND f.parent_id IS NOT DISTINCT FROM $2::uuid AND f.deleted_at IS NULL
        ORDER BY lower(f.name)`,
      [projectId, folderId],
    );
    const files: {
      id: string;
      name: string;
      extension: string;
      size_bytes: string;
      uploaded_at: Date;
      user_name: string | null;
      user_role: string | null;
    }[] = await this.ds.query(
      `SELECT x.id, x.display_name AS name, x.extension, x.size_bytes, x.uploaded_at,
              u.name AS user_name, u.role AS user_role
         FROM files x LEFT JOIN users u ON u.id = x.created_by
        WHERE x.project_id = $1 AND x.aux_folder_id IS NOT DISTINCT FROM $2::uuid AND ${READY_DOC}
        ORDER BY lower(x.display_name)`,
      [projectId, folderId],
    );
    const by = (name: string | null, role: string | null) =>
      partnerViewer && role === UserRole.ADMIN ? TEAM : name;
    return {
      project: { id: project.id, name: this.projectName(project, user), active: project.active },
      folderId,
      path,
      folders: folders.map((f) => ({
        id: f.id,
        name: f.name,
        folders: f.folders,
        files: f.files,
        updatedAt: f.updated_at,
        updatedBy: by(f.updated_by, f.updated_by_role),
      })),
      files: files.map((f) => ({
        id: f.id,
        name: f.name,
        extension: f.extension,
        sizeBytes: Number(f.size_bytes),
        updatedAt: f.uploaded_at,
        updatedBy: by(f.user_name, f.user_role),
      })),
    };
  }

  /**
   * Every document under a folder (or the whole project), with its path relative to it: what
   * "Baixar pasta" zips in the browser. Each file is still downloaded through its own signed link.
   */
  async tree(user: ClsUser, projectId: string, folderId: string | null) {
    await this.project(user, projectId);
    if (folderId) await this.folderOf(this.ds.manager, projectId, folderId);
    const rows: { id: string; path: string; size_bytes: string; uploaded_at: Date }[] =
      await this.ds.query(
        `WITH RECURSIVE tree AS (
           SELECT id, name::text || '/' AS path FROM aux_folders
            WHERE project_id = $1 AND parent_id IS NOT DISTINCT FROM $2::uuid AND deleted_at IS NULL
           UNION ALL
           SELECT c.id, t.path || c.name || '/' FROM aux_folders c JOIN tree t ON c.parent_id = t.id
            WHERE c.deleted_at IS NULL
         )
         SELECT x.id, COALESCE(t.path, '') || x.display_name AS path, x.size_bytes, x.uploaded_at
           FROM files x LEFT JOIN tree t ON t.id = x.aux_folder_id
          WHERE x.project_id = $1 AND ${READY_DOC}
            AND (x.aux_folder_id IS NOT DISTINCT FROM $2::uuid OR t.id IS NOT NULL)
          ORDER BY 2`,
        [projectId, folderId],
      );
    await this.audit.record('aux.download-folder', 'project', projectId, {
      folderId,
      files: rows.length,
    });
    return {
      items: rows.map((r) => ({
        id: r.id,
        path: r.path,
        sizeBytes: Number(r.size_bytes),
        updatedAt: r.uploaded_at,
      })),
      totalBytes: rows.reduce((sum, r) => sum + Number(r.size_bytes), 0),
    };
  }

  /** "Nova pasta": refused when a folder of the same name (any case) is already there. */
  async createFolder(user: ClsUser, dto: CreateAuxFolderDto) {
    this.assertAdmin(user);
    const parentId = dto.parentId ?? null;
    try {
      return await withTransaction(this.ds, async (manager) => {
        await this.lock(manager, dto.projectId);
        await this.project(user, dto.projectId, manager);
        if (parentId) await this.folderOf(manager, dto.projectId, parentId);
        if (await this.sibling(manager, dto.projectId, parentId, dto.name))
          throw this.nameTaken(dto.name);
        const id = await this.insertFolder(manager, user, dto.projectId, parentId, dto.name);
        await this.audit.record(
          'aux.folder-create',
          'aux_folder',
          id,
          { projectId: dto.projectId, parentId, name: dto.name },
          manager,
        );
        return { id, name: dto.name };
      });
    } catch (error) {
      throw isUniqueViolation(error) ? this.nameTaken(dto.name) : error;
    }
  }

  /** A folder dragged from the computer: reuses what exists (same name, any case), creates the rest. */
  async ensurePath(user: ClsUser, dto: EnsureAuxPathDto) {
    this.assertAdmin(user);
    return withTransaction(this.ds, async (manager) => {
      await this.lock(manager, dto.projectId);
      await this.project(user, dto.projectId, manager);
      let parentId = dto.parentId ?? null;
      if (parentId) await this.folderOf(manager, dto.projectId, parentId);
      const created: string[] = [];
      for (const name of dto.path) {
        const existing = await this.sibling(manager, dto.projectId, parentId, name);
        if (existing) {
          parentId = existing;
          continue;
        }
        parentId = await this.insertFolder(manager, user, dto.projectId, parentId, name);
        created.push(parentId);
      }
      if (created.length)
        await this.audit.record(
          'aux.folder-create',
          'aux_folder',
          parentId,
          { projectId: dto.projectId, path: dto.path, created: created.length },
          manager,
        );
      return { id: parentId! };
    });
  }

  async renameFolder(user: ClsUser, id: string, dto: RenameAuxFolderDto) {
    this.assertAdmin(user);
    try {
      return await withTransaction(this.ds, async (manager) => {
        const rows: { project_id: string; parent_id: string | null; name: string }[] =
          await manager.query(
            `SELECT project_id, parent_id, name FROM aux_folders WHERE id = $1 AND deleted_at IS NULL`,
            [id],
          );
        if (!rows.length) throw new ResourceNotFoundException('Pasta');
        const f = rows[0];
        await this.lock(manager, f.project_id);
        if (await this.sibling(manager, f.project_id, f.parent_id, dto.name, id))
          throw this.nameTaken(dto.name);
        await manager.getRepository(AuxFolder).update(id, { name: dto.name, updatedBy: user.id });
        await this.audit.record(
          'aux.folder-rename',
          'aux_folder',
          id,
          { from: f.name, to: dto.name },
          manager,
        );
        return { id, name: dto.name };
      });
    } catch (error) {
      throw isUniqueViolation(error) ? this.nameTaken(dto.name) : error;
    }
  }

  /** Logical delete of the folder, everything under it and their documents. */
  async removeFolder(user: ClsUser, id: string) {
    this.assertAdmin(user);
    await withTransaction(this.ds, async (manager) => {
      const rows: { project_id: string; name: string }[] = await manager.query(
        `SELECT project_id, name FROM aux_folders WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      if (!rows.length) throw new ResourceNotFoundException('Pasta');
      await this.lock(manager, rows[0].project_id);
      const subtree = `WITH RECURSIVE tree AS (
          SELECT id FROM aux_folders WHERE id = $1
          UNION ALL
          SELECT c.id FROM aux_folders c JOIN tree t ON c.parent_id = t.id WHERE c.deleted_at IS NULL
        )`;
      const files: unknown[] = await manager.query(
        `${subtree}, gone AS (
           UPDATE files x SET deleted_at = now(), deleted_by = $2
            WHERE x.aux_folder_id IN (SELECT id FROM tree) AND x.kind = 'AUX_DOC' AND x.deleted_at IS NULL
           RETURNING x.id
         ) SELECT id FROM gone`,
        [id, user.id],
      );
      const folders: unknown[] = await manager.query(
        `${subtree}, gone AS (
           UPDATE aux_folders f SET deleted_at = now(), deleted_by = $2, updated_by = $2
            WHERE f.id IN (SELECT id FROM tree) AND f.deleted_at IS NULL
           RETURNING f.id
         ) SELECT id FROM gone`,
        [id, user.id],
      );
      await this.audit.record(
        'aux.folder-delete',
        'aux_folder',
        id,
        { name: rows[0].name, folders: folders.length, files: files.length },
        manager,
      );
    });
  }

  /** Serialises folder changes of one project (two drops of the same folder must not duplicate it). */
  private lock(manager: EntityManager, projectId: string) {
    return manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `aux:${projectId}`,
    ]);
  }

  private async insertFolder(
    manager: EntityManager,
    user: ClsUser,
    projectId: string,
    parentId: string | null,
    name: string,
  ) {
    const result = await manager.getRepository(AuxFolder).insert({
      projectId,
      parentId,
      name,
      createdBy: user.id,
      updatedBy: user.id,
    });
    return (result.identifiers[0] as { id: string }).id;
  }
}
