import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';

import { seesAll } from '../../common/auth/permissions';
import { CommonErrorCodes } from '../../common/constants/error-codes';
import {
  BusinessException,
  ResourceNotFoundException,
  UnauthorizedOperationException,
} from '../../common/exceptions';
import { ClsUser, UserRole } from '../../common/types/cls-user';
import { queryRows } from '../../shared/helpers/sql';
import { withTransaction } from '../../shared/helpers/transaction';
import { isEarlierStepSql } from '../activities/activity.sql';
import { AuditService } from '../audit/audit.service';
import { CatalogService } from '../catalog/catalog.service';
import {
  CHAT_ATTACHMENT_EXTENSIONS,
  CHAT_MAX_ATTACHMENT_BYTES,
  isChatAttachmentExtension,
} from '../chat/chat.rules';
import { chatProjectAccessible } from '../chat/chat-access';
import { standardFileName } from '../pipeline/pipeline.rules';
import { PMO_NOTE_EXTENSIONS, PMO_NOTE_MAX_BYTES } from '../pmo/pmo.rules';
import { PipelineSyncService } from '../projects/pipeline-sync.service';
import { partnerSeesProjectSql } from '../projects/project-access';
import { CompleteUploadDto, StartUploadDto } from './dto/file.dto';
import { FileKind, FileStatus, StoredFile } from './entities/stored-file.entity';
import { DOWNLOAD_URL_SECONDS, STORAGE_DRIVER, StorageDriver } from './storage/storage.driver';

const MB = 1024 * 1024;

/** 16 MB parts (≤ 128 parts for 2 GB); bigger when needed to stay far below S3's 10 000. */
export function partSizeFor(size: number) {
  return Math.max(16 * MB, Math.ceil(size / 9000 / MB) * MB);
}

/**
 * Auxiliary documents take any type (templates come as .docx, .pptx, .kmz…) except what runs
 * when opened: they are only ever downloaded, but a downloaded script is still one click away.
 */
export const AUX_BLOCKED_EXTENSIONS = [
  'exe',
  'msi',
  'bat',
  'cmd',
  'com',
  'scr',
  'pif',
  'cpl',
  'dll',
  'jar',
  'ps1',
  'psm1',
  'vbs',
  'vbe',
  'js',
  'jse',
  'wsf',
  'wsh',
  'hta',
  'lnk',
  'reg',
  'sh',
  'app',
  'apk',
  'html',
  'htm',
  'svg',
];

export function extensionOf(fileName: string) {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(fileName);
  return m ? m[1].toLowerCase() : '';
}

/** Storage key segment: ASCII, no separators. */
function safeName(fileName: string) {
  return (
    fileName
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^[._]+/, '')
      .slice(-120) || 'arquivo'
  );
}

/** What a step hands on to the later steps of its site: its deliveries and its task attachments. */
export const HANDED_ON_KINDS: FileKind[] = [FileKind.SUBMISSION, FileKind.INPUT_PACKAGE];

export interface FileView {
  id: string;
  kind: FileKind;
  name: string;
  originalName: string;
  extension: string;
  sizeBytes: number;
  revision: number | null;
  note: string | null;
  uploadedAt: Date | null;
  uploadedBy: string | null;
  /** Input package: named slot (null = "Outros"). */
  field?: { id: string; name: string } | null;
  /** Task of a delivery or task attachment (null = whole site): reaches it and the later steps. */
  activity?: { id: string; deliverableName: string } | null;
}

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
    private readonly catalog: CatalogService,
    private readonly audit: AuditService,
    private readonly sync: PipelineSyncService,
  ) {}

  private repo(manager?: EntityManager) {
    return (manager ?? this.ds.manager).getRepository(StoredFile);
  }

  private storageError(error: unknown): never {
    this.logger.error(`storage failure: ${(error as Error)?.message}`);
    throw new BusinessException(
      CommonErrorCodes.STORAGE_UNAVAILABLE,
      'O armazenamento de arquivos não respondeu. Tente de novo em instantes.',
    );
  }

  /** Activity as seen for file rules (null when it does not exist or the partner may not see it). */
  private async activityFor(manager: EntityManager, activityId: string, user: ClsUser) {
    const rows: {
      id: string;
      site_id: string;
      partner_id: string | null;
      state: string;
      revision: number;
      site_code: string;
      code: string;
    }[] = await manager.query(
      `SELECT a.id, a.site_id, a.partner_id, a.state, a.revision, s.site_code, dt.code
         FROM activities a JOIN sites s ON s.id = a.site_id JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE a.id = $1 AND a.deleted_at IS NULL`,
      [activityId],
    );
    const a = rows[0];
    if (!a) return null;
    // A task with no executor has partner_id null: only an executor's own non-null id matches.
    if (user.role !== UserRole.ADMIN && (!user.partnerId || a.partner_id !== user.partnerId))
      return null;
    return a;
  }

  async startUpload(dto: StartUploadDto, user: ClsUser) {
    const ext = extensionOf(dto.fileName);
    if (dto.purpose === 'AUX_DOC') {
      // The name becomes a path inside the folder .zip, and Windows drops a
      // trailing dot or space ("x.exe." saves as "x.exe"), so both are refused.
      if (/[/\\]/.test(dto.fileName) || /[. ]$/.test(dto.fileName))
        throw new BusinessException(
          CommonErrorCodes.FILE_TYPE_NOT_ALLOWED,
          'O nome do arquivo não pode ter / ou \\ nem terminar em ponto ou espaço.',
        );
      if (AUX_BLOCKED_EXTENSIONS.includes(ext))
        throw new BusinessException(
          CommonErrorCodes.FILE_TYPE_NOT_ALLOWED,
          `Arquivos .${ext} não podem ir para os docs auxiliares (programas e scripts).`,
        );
    } else if (dto.purpose === 'PMO_NOTE') {
      if (!PMO_NOTE_EXTENSIONS.includes(ext))
        throw new BusinessException(
          CommonErrorCodes.FILE_TYPE_NOT_ALLOWED,
          `No histórico do "Fazer?", anexe ${PMO_NOTE_EXTENSIONS.join(', ')}.`,
        );
      if (dto.size > PMO_NOTE_MAX_BYTES)
        throw new BusinessException(
          CommonErrorCodes.UPLOAD_INVALID,
          `Anexos do histórico podem ter até ${PMO_NOTE_MAX_BYTES / 1024 / 1024} MB.`,
        );
    } else {
      const settings = await this.catalog.settings();
      if (!ext || !settings.allowedExtensions.includes(ext))
        throw new BusinessException(
          CommonErrorCodes.FILE_TYPE_NOT_ALLOWED,
          `Tipo de arquivo não aceito. Use: ${settings.allowedExtensions.join(', ')}.`,
        );
    }

    let siteId: string | null = null;
    let projectId: string | null = null;
    let activityId: string | null = null;
    let revision: number | null = null;
    let kind: FileKind;
    let fieldId: string | null = null;
    let auxFolderId: string | null = null;
    if (dto.purpose === 'PMO_NOTE') {
      // "Fazer?" of the Painel PMO: internal, admin only; tied to its note when the note is saved.
      if (user.role !== UserRole.ADMIN)
        throw new UnauthorizedOperationException('Só o administrador anexa arquivos ao histórico.');
      kind = FileKind.PMO_NOTE;
    } else if (dto.purpose === 'AUX_DOC') {
      // Docs auxiliares: the admin uploads, everyone who may look at the project downloads.
      if (user.role !== UserRole.ADMIN)
        throw new UnauthorizedOperationException('Só o administrador envia docs auxiliares.');
      const project: unknown[] = await this.ds.query(
        `SELECT 1 FROM projects WHERE id = $1 AND deleted_at IS NULL`,
        [dto.projectId],
      );
      if (!project.length) throw new ResourceNotFoundException('Projeto');
      if (dto.folderId) {
        const folder: unknown[] = await this.ds.query(
          `SELECT 1 FROM aux_folders WHERE id = $1 AND project_id = $2 AND deleted_at IS NULL`,
          [dto.folderId, dto.projectId],
        );
        if (!folder.length) throw new ResourceNotFoundException('Pasta');
        auxFolderId = dto.folderId;
      }
      projectId = dto.projectId!;
      kind = FileKind.AUX_DOC;
    } else if (dto.purpose === 'INPUT_PACKAGE') {
      if (user.role !== UserRole.ADMIN)
        throw new UnauthorizedOperationException('Só o administrador monta o pacote de entrada.');
      const site: { project_id: string }[] = await this.ds.query(
        `SELECT project_id FROM sites WHERE id = $1 AND deleted_at IS NULL`,
        [dto.siteId],
      );
      if (!site.length) throw new ResourceNotFoundException('Site');
      siteId = dto.siteId!;
      kind = FileKind.INPUT_PACKAGE;
      if (dto.activityId) {
        // Attachment for one task only (e.g. the old project for the PPI).
        const own: unknown[] = await this.ds.query(
          `SELECT 1 FROM activities WHERE id = $1 AND site_id = $2 AND deleted_at IS NULL`,
          [dto.activityId, siteId],
        );
        if (!own.length) throw new ResourceNotFoundException('Atividade');
        activityId = dto.activityId;
      }
      if (dto.fieldId) {
        const field: unknown[] = await this.ds.query(
          `SELECT 1 FROM attachment_fields WHERE id = $1 AND project_id = $2 AND active = true AND deleted_at IS NULL`,
          [dto.fieldId, site[0].project_id],
        );
        if (!field.length)
          throw new BusinessException(
            CommonErrorCodes.VALIDATION_FAILED,
            'Campo de anexo inválido para este projeto.',
          );
        fieldId = dto.fieldId;
      }
    } else if (dto.purpose === 'REVIEW_ATTACHMENT') {
      // Marked-up file of the reviewer; linked to the review when the decision is registered.
      if (user.role !== UserRole.ADMIN)
        throw new UnauthorizedOperationException('Só a revisão interna anexa arquivos à revisão.');
      const a = await this.activityFor(this.ds.manager, dto.activityId!, user);
      if (!a) throw new ResourceNotFoundException('Atividade');
      if (!['DELIVERED', 'IN_REVIEW', 'SENT_TO_CLIENT'].includes(a.state))
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          'Anexos de revisão só podem ser enviados com a entrega em revisão ou com o cliente.',
        );
      siteId = a.site_id;
      activityId = a.id;
      revision = a.revision;
      kind = FileKind.REVIEW_ATTACHMENT;
    } else if (dto.purpose === 'PREMISES') {
      // Premises of the project (AI pre-review): admin only, PDF only; belongs to the project, not a site.
      if (user.role !== UserRole.ADMIN)
        throw new UnauthorizedOperationException('Só o administrador envia as premissas.');
      if (ext !== 'pdf')
        throw new BusinessException(
          CommonErrorCodes.FILE_TYPE_NOT_ALLOWED,
          'As premissas devem ser um arquivo PDF.',
        );
      const project: unknown[] = await this.ds.query(
        `SELECT 1 FROM projects WHERE id = $1 AND deleted_at IS NULL`,
        [dto.projectId],
      );
      if (!project.length) throw new ResourceNotFoundException('Projeto');
      projectId = dto.projectId!;
      kind = FileKind.PREMISES;
    } else if (dto.purpose === 'CHAT_ATTACHMENT') {
      // Rollup Bot: a print, PDF or spreadsheet sent with a question about a project.
      if (!isChatAttachmentExtension(ext))
        throw new BusinessException(
          CommonErrorCodes.FILE_TYPE_NOT_ALLOWED,
          `No chat, anexe ${CHAT_ATTACHMENT_EXTENSIONS.join(', ')}.`,
        );
      if (dto.size > CHAT_MAX_ATTACHMENT_BYTES)
        throw new BusinessException(
          CommonErrorCodes.UPLOAD_INVALID,
          `Anexos do chat podem ter até ${CHAT_MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`,
        );
      if (!(await chatProjectAccessible(this.ds.manager, user, dto.projectId!)))
        throw new ResourceNotFoundException('Projeto');
      projectId = dto.projectId!;
      kind = FileKind.CHAT_ATTACHMENT;
    } else {
      const a = await this.activityFor(this.ds.manager, dto.activityId!, user);
      if (!a) throw new ResourceNotFoundException('Atividade');
      if (a.state !== 'IN_PROGRESS')
        throw new BusinessException(
          CommonErrorCodes.TRANSITION_NOT_ALLOWED,
          'Envie arquivos com a atividade em andamento (inicie a atividade antes).',
        );
      siteId = a.site_id;
      activityId = a.id;
      revision = a.revision;
      kind = FileKind.SUBMISSION;
    }

    const id = randomUUID();
    const contentType = dto.contentType || 'application/octet-stream';
    const key =
      kind === FileKind.PREMISES
        ? `projects/${projectId}/premises/${id}/${safeName(dto.fileName)}`
        : kind === FileKind.CHAT_ATTACHMENT
          ? `projects/${projectId}/chat/${id}/${safeName(dto.fileName)}`
          : kind === FileKind.AUX_DOC
            ? `projects/${projectId}/aux/${id}/${safeName(dto.fileName)}`
            : kind === FileKind.PMO_NOTE
              ? `pmo/notes/${id}/${safeName(dto.fileName)}`
              : `sites/${siteId}/${kind.toLowerCase()}/${id}/${safeName(dto.fileName)}`;
    const partSize = partSizeFor(dto.size);
    let uploadId: string;
    try {
      uploadId = await this.storage.createMultipart(key, contentType);
    } catch (error) {
      this.storageError(error);
    }
    await this.repo().insert({
      id,
      kind,
      status: FileStatus.UPLOADING,
      siteId,
      projectId,
      activityId,
      revision,
      fieldId,
      auxFolderId,
      partnerId: user.role === UserRole.PARTNER ? user.partnerId : null,
      originalName: dto.fileName,
      displayName: dto.fileName,
      extension: ext,
      contentType,
      sizeBytes: dto.size,
      storageKey: key,
      uploadId,
      partSize,
      note: dto.note ?? null,
      createdBy: user.id,
    });
    return { fileId: id, partSize, partCount: Math.ceil(dto.size / partSize) };
  }

  /** The uploader (or an admin) drives an unfinished upload. */
  private async pending(fileId: string, user: ClsUser) {
    const file = await this.repo().findOneBy({ id: fileId });
    if (!file || file.status !== FileStatus.UPLOADING || !file.uploadId)
      throw new ResourceNotFoundException('Envio');
    // Chat files: only their sender (the conversation is private, admins included).
    if (
      file.createdBy !== user.id &&
      (user.role !== UserRole.ADMIN || file.kind === FileKind.CHAT_ATTACHMENT)
    )
      throw new ResourceNotFoundException('Envio');
    return file;
  }

  async partUrls(fileId: string, partNumbers: number[], user: ClsUser) {
    const file = await this.pending(fileId, user);
    const partCount = Math.ceil(file.sizeBytes / file.partSize!);
    if (partNumbers.some((n) => n > partCount))
      throw new BusinessException(CommonErrorCodes.UPLOAD_INVALID, 'Parte fora do arquivo.');
    try {
      const urls = await Promise.all(
        partNumbers.map(async (n) => ({
          partNumber: n,
          url: await this.storage.presignPart(file.storageKey, file.uploadId!, n),
        })),
      );
      return { parts: urls };
    } catch (error) {
      this.storageError(error);
    }
  }

  /** Parts already stored (resume after a dropped connection). */
  async uploadedParts(fileId: string, user: ClsUser) {
    const file = await this.pending(fileId, user);
    try {
      const parts = await this.storage.listParts(file.storageKey, file.uploadId!);
      return {
        partSize: file.partSize,
        partCount: Math.ceil(file.sizeBytes / file.partSize!),
        parts,
      };
    } catch (error) {
      this.storageError(error);
    }
  }

  async complete(fileId: string, dto: CompleteUploadDto, user: ClsUser) {
    const file = await this.pending(fileId, user);
    const partCount = Math.ceil(file.sizeBytes / file.partSize!);
    const numbers = new Set(dto.parts.map((p) => p.partNumber));
    if (numbers.size !== partCount || [...numbers].some((n) => n > partCount))
      throw new BusinessException(
        CommonErrorCodes.UPLOAD_INVALID,
        'Ainda faltam partes do arquivo. Continue o envio.',
      );

    try {
      await this.storage.completeMultipart(file.storageKey, file.uploadId!, dto.parts);
    } catch (error) {
      this.logger.warn(`complete failed for ${file.id}: ${(error as Error)?.message}`);
      throw new BusinessException(
        CommonErrorCodes.UPLOAD_INVALID,
        'Não foi possível juntar as partes do arquivo. Continue o envio.',
      );
    }
    const stored = await this.storage.head(file.storageKey).catch(() => null);
    if (stored !== file.sizeBytes)
      throw new BusinessException(
        CommonErrorCodes.UPLOAD_INVALID,
        'O arquivo recebido não tem o tamanho esperado. Envie de novo.',
      );

    await withTransaction(this.ds, async (manager) => {
      let displayName = file.originalName;
      if (file.kind === FileKind.SUBMISSION) {
        // The revision must still be the one being worked on (no review happened meanwhile).
        const rows: { state: string; revision: number; site_code: string; code: string }[] =
          await manager.query(
            `SELECT a.state, a.revision, s.site_code, dt.code FROM activities a
             JOIN sites s ON s.id = a.site_id JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
            WHERE a.id = $1 AND a.deleted_at IS NULL FOR UPDATE OF a`,
            [file.activityId],
          );
        const a = rows[0];
        if (!a || a.revision !== file.revision || a.state !== 'IN_PROGRESS')
          throw new BusinessException(
            CommonErrorCodes.STALE_STATE,
            'A atividade mudou durante o envio (revisão ou situação). Envie o arquivo de novo.',
          );
        const base = standardFileName(a.site_code, a.code, a.revision, file.extension);
        const taken: { display_name: string }[] = await manager.query(
          `SELECT display_name FROM files WHERE activity_id = $1 AND revision = $2 AND status = 'READY' AND deleted_at IS NULL`,
          [file.activityId, file.revision],
        );
        const names = new Set(taken.map((t) => t.display_name));
        displayName = base;
        for (let i = 2; names.has(displayName); i++)
          displayName = base.replace(/(\.[^.]+)$/, `_${i}$1`);
      }
      // Docs auxiliares: a file with the name of one already in the folder is its new version
      // (the list shows who sent it and when; the older one leaves the list, kept in the bucket).
      const replaced =
        file.kind === FileKind.AUX_DOC ? await this.replaceAuxNamesake(manager, file, user) : 0;
      const aiReviewTurnedOn =
        file.kind === FileKind.PREMISES && file.projectId
          ? await this.turnOnAiReviewOnFirstPremises(manager, file)
          : undefined;
      await manager.getRepository(StoredFile).update(file.id, {
        status: FileStatus.READY,
        uploadId: null,
        displayName,
        uploadedAt: new Date(),
        updatedBy: user.id,
      });
      const packageReady =
        file.kind === FileKind.INPUT_PACKAGE && file.siteId
          ? await this.markPackageReady(manager, file.siteId, user.id)
          : undefined;
      await this.audit.record(
        'file.upload',
        'file',
        file.id,
        {
          kind: file.kind,
          siteId: file.siteId,
          activityId: file.activityId,
          revision: file.revision,
          size: file.sizeBytes,
          ...((file.kind === FileKind.PREMISES || file.kind === FileKind.AUX_DOC) && {
            projectId: file.projectId,
          }),
          ...(file.kind === FileKind.AUX_DOC && { folderId: file.auxFolderId, replaced }),
          ...(aiReviewTurnedOn !== undefined && { aiReviewTurnedOn }),
          ...(packageReady && { packageReady }),
        },
        manager,
      );
    });
    return this.view(await this.repo().findOneByOrFail({ id: file.id }), null);
  }

  /** Logical delete of the ready AUX_DOC files of the same folder with the same name (any case). */
  /**
   * The first attachment of the input package (whole site or one task) means the material is
   * there: the site package becomes ready and the SLA clock starts, as "Marcar como pronto".
   * Marking it pending again by hand stays possible; only a new upload marks it ready again.
   */
  private async markPackageReady(manager: EntityManager, siteId: string, actorId: string) {
    const rows = await queryRows(
      manager,
      `UPDATE sites SET input_package_ready_at = now(), updated_at = now(), updated_by = $2
        WHERE id = $1 AND input_package_ready_at IS NULL AND deleted_at IS NULL RETURNING id`,
      [siteId, actorId],
    );
    if (!rows.length) return false;
    await this.sync.syncSites(manager, [siteId], actorId);
    return true;
  }

  private async replaceAuxNamesake(manager: EntityManager, file: StoredFile, user: ClsUser) {
    // Two versions of one name finishing at once: the second waits and replaces the first.
    await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `aux:${file.projectId}`,
    ]);
    const folder: unknown[] = file.auxFolderId
      ? await manager.query(`SELECT 1 FROM aux_folders WHERE id = $1 AND deleted_at IS NULL`, [
          file.auxFolderId,
        ])
      : [true];
    if (!folder.length)
      throw new BusinessException(
        CommonErrorCodes.STALE_STATE,
        'A pasta foi excluída durante o envio. Escolha outra pasta e envie de novo.',
      );
    const gone: unknown[] = await manager.query(
      `WITH gone AS (
         UPDATE files SET deleted_at = now(), deleted_by = $1
          WHERE project_id = $2 AND aux_folder_id IS NOT DISTINCT FROM $3::uuid AND kind = 'AUX_DOC'
            AND status = 'READY' AND deleted_at IS NULL AND id <> $4
            AND lower(display_name) = lower($5)
         RETURNING id
       ) SELECT id FROM gone`,
      [user.id, file.projectId, file.auxFolderId, file.id, file.displayName],
    );
    return gone.length;
  }

  /**
   * The project's first premises becoming ready turn the AI pre-review on for its PRE-SOLUCAO and
   * PPI pipeline items (spec §6.1 "nasce ligada"). Only the first one: once the project ever had a
   * ready premises file, the admin's choice is kept (turned off stays off). Called inside the
   * completion's transaction, before this file is marked READY. Returns the items turned on, or
   * undefined when this is not the first premises file.
   */
  private async turnOnAiReviewOnFirstPremises(
    manager: EntityManager,
    file: StoredFile,
  ): Promise<number | undefined> {
    // Serialises concurrent first uploads of the same project.
    await manager.query(`SELECT 1 FROM projects WHERE id = $1 FOR UPDATE`, [file.projectId]);
    const earlier: unknown[] = await manager.query(
      `SELECT 1 FROM files
        WHERE project_id = $1 AND kind = 'PREMISES' AND status = 'READY' AND id <> $2
        LIMIT 1`,
      [file.projectId, file.id],
    );
    if (earlier.length) return undefined;
    // In a CTE: a bare UPDATE … RETURNING comes back from TypeORM as [rows, count].
    const updated: unknown[] = await manager.query(
      `WITH u AS (
         UPDATE project_deliverables pd SET ai_review_enabled = true, updated_at = now()
           FROM deliverable_types dt
          WHERE dt.id = pd.deliverable_type_id AND pd.project_id = $1
            AND dt.ai_review_capable AND pd.ai_review_enabled = false
          RETURNING pd.id
       )
       SELECT id FROM u`,
      [file.projectId],
    );
    return updated.length;
  }

  async abort(fileId: string, user: ClsUser) {
    const file = await this.pending(fileId, user);
    await this.storage.abortMultipart(file.storageKey, file.uploadId!).catch(() => undefined);
    await this.repo().update(file.id, {
      deletedAt: new Date(),
      deletedBy: user.id,
      uploadId: null,
    });
  }

  /**
   * May this user download this file? Admin and PMO: every file (the PMO reads all the work).
   * Partners: only what belongs to their company's work.
   */
  private async canSee(file: StoredFile, user: ClsUser) {
    // Rollup Bot conversations are private: only the person who sent the file, admins included.
    if (file.kind === FileKind.CHAT_ATTACHMENT) return file.createdBy === user.id;
    if (seesAll(user.role)) return true;
    if (user.role !== UserRole.PARTNER || !user.partnerId) return false;
    // Premises and the PMO's "Fazer?" history are internal: never reach a partner.
    if (file.kind === FileKind.PREMISES || file.kind === FileKind.PMO_NOTE) return false;
    // Docs auxiliares: any executor who may look at the (active) project, with or without a task.
    if (file.kind === FileKind.AUX_DOC) {
      const rows: unknown[] = await this.ds.query(
        `SELECT 1 FROM projects p WHERE p.id = $1 AND p.deleted_at IS NULL AND p.active = true
            AND ${partnerSeesProjectSql('p.id', '$2')}`,
        [file.projectId, user.partnerId],
      );
      return rows.length > 0;
    }
    if (file.kind === FileKind.INPUT_PACKAGE && !file.activityId) {
      // Site-wide material: any executor with a task on the site.
      const rows: unknown[] = await this.ds.query(
        `SELECT 1 FROM activities WHERE site_id = $1 AND partner_id = $2 AND deleted_at IS NULL LIMIT 1`,
        [file.siteId, user.partnerId],
      );
      return rows.length > 0;
    }
    // Review attachments become visible to the partner only once the decision is registered.
    if (file.kind === FileKind.REVIEW_ATTACHMENT && !file.reviewId) return false;
    // Their own task, or (deliveries and task attachments) a later step of the same site: whoever
    // takes a step receives the material of the ones before it.
    const rows: unknown[] = await this.ds.query(
      `SELECT 1 FROM activities src
         JOIN activities own ON own.site_id = src.site_id AND own.partner_id = $2 AND own.deleted_at IS NULL
        WHERE src.id = $1 AND src.deleted_at IS NULL
          AND (own.id = src.id OR ($3 AND ${isEarlierStepSql('src', 'own')}))
        LIMIT 1`,
      [file.activityId, user.partnerId, HANDED_ON_KINDS.includes(file.kind)],
    );
    return rows.length > 0;
  }

  async download(fileId: string, user: ClsUser) {
    const file = await this.repo().findOneBy({ id: fileId });
    // Same answer for "does not exist" and "not yours": no probing of other partners' files.
    if (!file || file.status !== FileStatus.READY || !(await this.canSee(file, user)))
      throw new ResourceNotFoundException('Arquivo');
    let url: string;
    try {
      url = await this.storage.presignDownload(
        file.storageKey,
        file.displayName,
        file.contentType,
        DOWNLOAD_URL_SECONDS,
      );
    } catch (error) {
      this.storageError(error);
    }
    await this.audit.record('file.download', 'file', file.id, {
      kind: file.kind,
      siteId: file.siteId,
    });
    return { url, name: file.displayName, expiresInSeconds: DOWNLOAD_URL_SECONDS };
  }

  /**
   * Logical delete. Admin: any file but someone else's chat attachment. Executor: only a
   * submission of its own task, of the revision being worked on, while the task is in progress
   * (before delivering, or after taking the delivery back): what was delivered stays as it was.
   */
  async remove(fileId: string, user: ClsUser) {
    const file = await this.repo().findOneBy({ id: fileId });
    // A chat attachment is not the admin's to manage (it belongs to a private conversation).
    if (!file || (file.kind === FileKind.CHAT_ATTACHMENT && file.createdBy !== user.id))
      throw new ResourceNotFoundException('Arquivo');
    await withTransaction(this.ds, async (manager) => {
      if (user.role !== UserRole.ADMIN) {
        if (file.kind !== FileKind.SUBMISSION || !file.activityId)
          throw new ResourceNotFoundException('Arquivo');
        const a = await this.activityFor(manager, file.activityId, user);
        if (!a) throw new ResourceNotFoundException('Arquivo');
        // Under the task's lock: a delivery cannot happen between this check and the delete.
        const [locked]: { state: string; revision: number }[] = await manager.query(
          `SELECT state, revision FROM activities WHERE id = $1 FOR UPDATE`,
          [a.id],
        );
        if (locked.state !== 'IN_PROGRESS' || locked.revision !== file.revision)
          throw new BusinessException(
            CommonErrorCodes.TRANSITION_NOT_ALLOWED,
            'Só dá para tirar arquivos da revisão atual com a tarefa em andamento. Se já entregou e a revisão não começou, resgate a entrega.',
          );
      }
      // Logical delete only: the object stays in the bucket (spec: nothing is really deleted).
      await manager.update(StoredFile, file.id, { deletedAt: new Date(), deletedBy: user.id });
    });
    await this.audit.record('file.delete', 'file', file.id, {
      kind: file.kind,
      siteId: file.siteId,
      name: file.displayName,
    });
  }

  view(f: StoredFile, uploadedBy: string | null): FileView {
    return {
      id: f.id,
      kind: f.kind,
      name: f.displayName,
      originalName: f.originalName,
      extension: f.extension,
      sizeBytes: f.sizeBytes,
      revision: f.revision,
      note: f.note,
      uploadedAt: f.uploadedAt,
      uploadedBy,
    };
  }

  /** Ready files of a site and/or activity, newest first, with the uploader name. */
  async list(
    filter: {
      siteId?: string;
      projectId?: string;
      activityId?: string;
      kind?: FileKind;
      unlinked?: boolean;
      /** Input package seen from a task: site-wide files plus the ones of this task. */
      packageFor?: string;
      /** Deliveries and task attachments of the steps before this task on its site. */
      beforeTask?: string;
    },
    partnerViewer = false,
  ): Promise<FileView[]> {
    const where = [`f.status = 'READY'`, 'f.deleted_at IS NULL'];
    const params: unknown[] = [];
    if (filter.siteId) where.push(`f.site_id = $${params.push(filter.siteId)}`);
    if (filter.projectId) where.push(`f.project_id = $${params.push(filter.projectId)}`);
    if (filter.activityId) where.push(`f.activity_id = $${params.push(filter.activityId)}`);
    if (filter.kind) where.push(`f.kind = $${params.push(filter.kind)}`);
    if (filter.unlinked) where.push('f.review_id IS NULL');
    if (filter.packageFor)
      where.push(`(f.activity_id IS NULL OR f.activity_id = $${params.push(filter.packageFor)})`);
    if (filter.beforeTask) {
      where.push(`f.kind::text = ANY($${params.push(HANDED_ON_KINDS)}::text[])`);
      where.push(`f.activity_id IN (
        SELECT src.id FROM activities own JOIN activities src ON src.site_id = own.site_id
         WHERE own.id = $${params.push(filter.beforeTask)} AND ${isEarlierStepSql('src', 'own')})`);
    }
    const rows: (Record<string, unknown> & { id: string })[] = await this.ds.query(
      `SELECT f.id, f.kind, f.display_name, f.original_name, f.extension, f.size_bytes, f.revision, f.note, f.uploaded_at,
              u.name AS user_name, u.role AS user_role, af.id AS field_id, af.name AS field_name,
              f.activity_id, dt.name AS activity_deliverable
         FROM files f LEFT JOIN users u ON u.id = f.created_by
         LEFT JOIN attachment_fields af ON af.id = f.field_id
         LEFT JOIN activities fa ON fa.id = f.activity_id
         LEFT JOIN deliverable_types dt ON dt.id = fa.deliverable_type_id
        WHERE ${where.join(' AND ')}
        ORDER BY f.revision DESC NULLS LAST, af.position NULLS LAST, f.uploaded_at DESC`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind as FileKind,
      name: r.display_name as string,
      originalName: r.original_name as string,
      extension: r.extension as string,
      sizeBytes: Number(r.size_bytes),
      revision: r.revision as number | null,
      note: r.note as string | null,
      uploadedAt: r.uploaded_at as Date | null,
      uploadedBy:
        partnerViewer && r.user_role === 'ADMIN'
          ? 'Equipe Rollup'
          : ((r.user_name as string | null) ?? null),
      field: r.field_id ? { id: r.field_id as string, name: r.field_name as string } : null,
      activity:
        HANDED_ON_KINDS.includes(r.kind as FileKind) && r.activity_id
          ? { id: r.activity_id as string, deliverableName: r.activity_deliverable as string }
          : null,
    }));
  }

  /** Ready premises of a project, oldest first (input of the AI pre-review). */
  async premisesOf(manager: EntityManager, projectId: string): Promise<StoredFile[]> {
    return this.repo(manager).find({
      where: { projectId, kind: FileKind.PREMISES, status: FileStatus.READY },
      order: { createdAt: 'ASC' },
    });
  }

  /** Premises as listed on the project screen (admin and PMO). */
  premisesView(projectId: string) {
    return this.list({ projectId, kind: FileKind.PREMISES });
  }

  async hasSubmission(manager: EntityManager, activityId: string, revision: number) {
    const rows: unknown[] = await manager.query(
      `SELECT 1 FROM files WHERE activity_id = $1 AND revision = $2 AND kind = 'SUBMISSION' AND status = 'READY' AND deleted_at IS NULL LIMIT 1`,
      [activityId, revision],
    );
    return rows.length > 0;
  }

  /** Cron: abandon uploads untouched for 7 days. */
  async purgeStaleUploads() {
    const stale = await this.repo()
      .createQueryBuilder('f')
      .where('f.status = :s', { s: FileStatus.UPLOADING })
      .andWhere(`f.created_at < now() - interval '7 days'`)
      .getMany();
    for (const f of stale) {
      if (f.uploadId)
        await this.storage.abortMultipart(f.storageKey, f.uploadId).catch(() => undefined);
      await this.repo().update(f.id, { deletedAt: new Date(), uploadId: null });
    }
    return stale.length;
  }
}
