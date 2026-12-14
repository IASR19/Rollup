import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException, ResourceNotFoundException } from '../../common/exceptions';
import { AppClsStore } from '../../common/types/cls-user';
import { withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { PmoNoteDto, PmoWorkDecisionDto } from './dto/pmo.dto';
import { WorkDecision, WorkNoteKind } from './pmo.rules';

export interface PmoNoteView {
  id: string;
  kind: WorkNoteKind;
  text: string | null;
  saidBy: string | null;
  saidOn: string | null;
  createdAt: Date;
  /** Who registered it. */
  by: string | null;
  files: { id: string; name: string; sizeBytes: number }[];
}

/**
 * "Fazer?" of the Painel PMO: an internal control of ours (not the sheet's, no import touches it,
 * nothing changes in projects or tasks). Every PMTS starts as DO; marking SKIP needs the reason,
 * and the history keeps each change and every note added later (e-mails that came after…), with
 * their files. The admin writes; the PMO account reads.
 */
@Injectable()
export class PmoWorkService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly cls: ClsService<AppClsStore>,
    private readonly audit: AuditService,
  ) {}

  private actorId(): string | null {
    return this.cls.isActive() ? (this.cls.get('user')?.id ?? null) : null;
  }

  private async lockSite(manager: EntityManager, id: string) {
    const rows: { work_decision: WorkDecision }[] = await manager.query(
      `SELECT work_decision FROM pmo_sites WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [id],
    );
    if (!rows.length) throw new ResourceNotFoundException('PMTS');
    return rows[0].work_decision;
  }

  /** Inserts a history entry and ties its files (uploaded by this admin, not tied yet). */
  private async insertNote(
    manager: EntityManager,
    pmoSiteId: string,
    kind: WorkNoteKind,
    dto: PmoNoteDto,
    actorId: string | null,
  ) {
    const fileIds = [...new Set(dto.fileIds ?? [])];
    if (fileIds.length) {
      const ok: { id: string }[] = await manager.query(
        `SELECT id FROM files
          WHERE id = ANY($1) AND kind = 'PMO_NOTE' AND created_by = $2 AND status = 'READY'
            AND deleted_at IS NULL AND pmo_note_id IS NULL
          FOR UPDATE`,
        [fileIds, actorId],
      );
      if (ok.length !== fileIds.length)
        throw new BusinessException(
          CommonErrorCodes.PMO_NOTE_ATTACHMENT_INVALID,
          'Um dos anexos não está disponível. Envie o arquivo de novo.',
        );
    }
    const [note]: { id: string }[] = await manager.query(
      `INSERT INTO pmo_site_notes (pmo_site_id, kind, text, said_by, said_on, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [pmoSiteId, kind, dto.text ?? null, dto.saidBy ?? null, dto.saidOn ?? null, actorId],
    );
    if (fileIds.length)
      await manager.query(
        `UPDATE files SET pmo_note_id = $1, updated_at = now(), updated_by = $3 WHERE id = ANY($2)`,
        [note.id, fileIds, actorId],
      );
    return { id: note.id, files: fileIds.length };
  }

  /** Marks "Fazer" or "Não fazer" (the latter with its reason), keeping it in the history. */
  async setDecision(id: string, dto: PmoWorkDecisionDto) {
    const actorId = this.actorId();
    if (dto.decision === 'SKIP' && !dto.text)
      throw new BusinessException(
        CommonErrorCodes.VALIDATION_FAILED,
        'Escreva o motivo para não fazer.',
      );
    return withTransaction(this.ds, async (manager) => {
      const current = await this.lockSite(manager, id);
      if (current === dto.decision)
        throw new BusinessException(
          CommonErrorCodes.PMO_WORK_UNCHANGED,
          dto.decision === 'SKIP'
            ? 'Este PMTS já está como "Não fazer".'
            : 'Este PMTS já está como "Fazer".',
        );
      await manager.query(
        `UPDATE pmo_sites SET work_decision = $2, work_decision_at = now(), work_decision_by = $3,
                updated_at = now(), updated_by = $3
          WHERE id = $1`,
        [id, dto.decision, actorId],
      );
      const note = await this.insertNote(manager, id, dto.decision, dto, actorId);
      await this.audit.record(
        'pmo.work_decision',
        'pmo_site',
        id,
        { decision: dto.decision, noteId: note.id, attachments: note.files },
        manager,
      );
      return this.workOf(manager, id);
    });
  }

  /** Adds to the history (an e-mail that came after, a new conversation…), with or without files. */
  async addNote(id: string, dto: PmoNoteDto) {
    const actorId = this.actorId();
    if (!dto.text && !dto.fileIds?.length)
      throw new BusinessException(
        CommonErrorCodes.PMO_NOTE_EMPTY,
        'Escreva o que aconteceu ou anexe um arquivo.',
      );
    return withTransaction(this.ds, async (manager) => {
      await this.lockSite(manager, id);
      const note = await this.insertNote(manager, id, 'NOTE', dto, actorId);
      await this.audit.record(
        'pmo.work_note',
        'pmo_site',
        id,
        { noteId: note.id, attachments: note.files },
        manager,
      );
      return this.workOf(manager, id);
    });
  }

  /** The "Fazer?" of a PMTS as the list shows it. */
  private async workOf(manager: EntityManager, id: string) {
    const [r]: {
      work_decision: WorkDecision;
      work_decision_at: Date | null;
      by_name: string | null;
      notes: number;
    }[] = await manager.query(
      `SELECT p.work_decision, p.work_decision_at,
              (SELECT u.name FROM users u WHERE u.id = p.work_decision_by) AS by_name,
              (SELECT COUNT(*)::int FROM pmo_site_notes n WHERE n.pmo_site_id = p.id) AS notes
         FROM pmo_sites p WHERE p.id = $1`,
      [id],
    );
    return {
      id,
      work: { decision: r.work_decision, at: r.work_decision_at, by: r.by_name, notes: r.notes },
    };
  }

  /** The history, newest first, with who registered each entry and its files. */
  async notes(id: string): Promise<{ items: PmoNoteView[] }> {
    const found: unknown[] = await this.ds.query(
      'SELECT 1 FROM pmo_sites WHERE id = $1 AND deleted_at IS NULL',
      [id],
    );
    if (!found.length) throw new ResourceNotFoundException('PMTS');
    const rows: {
      id: string;
      kind: WorkNoteKind;
      text: string | null;
      said_by: string | null;
      said_on: string | null;
      created_at: Date;
      by_name: string | null;
      files: { id: string; name: string; sizeBytes: number }[] | null;
    }[] = await this.ds.query(
      `SELECT n.id, n.kind, n.text, n.said_by, to_char(n.said_on, 'YYYY-MM-DD') AS said_on,
              n.created_at, u.name AS by_name,
              (SELECT json_agg(json_build_object('id', f.id, 'name', f.display_name,
                                                 'sizeBytes', f.size_bytes) ORDER BY f.uploaded_at)
                 FROM files f
                WHERE f.pmo_note_id = n.id AND f.status = 'READY' AND f.deleted_at IS NULL) AS files
         FROM pmo_site_notes n LEFT JOIN users u ON u.id = n.created_by
        WHERE n.pmo_site_id = $1
        ORDER BY n.created_at DESC, n.id`,
      [id],
    );
    return {
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        text: r.text,
        saidBy: r.said_by,
        saidOn: r.said_on,
        createdAt: r.created_at,
        by: r.by_name,
        files: (r.files ?? []).map((f) => ({ ...f, sizeBytes: Number(f.sizeBytes) })),
      })),
    };
  }
}
