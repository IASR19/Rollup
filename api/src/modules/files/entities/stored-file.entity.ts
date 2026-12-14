import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Activity } from '../../activities/entities/activity.entities';
import { AuxFolder } from '../../aux-docs/entities/aux-folder.entity';
import { ChatMessage } from '../../chat/entities/chat-message.entity';
import { PmoSiteNote } from '../../pmo/entities/pmo.entities';
import { AttachmentField, Project } from '../../projects/entities/project.entities';
import { Site } from '../../sites/entities/site.entity';

export enum FileKind {
  /** Reference documents and survey photos of a site, uploaded by the admin. */
  INPUT_PACKAGE = 'INPUT_PACKAGE',
  /** Partner delivery of an activity, tied to a revision. */
  SUBMISSION = 'SUBMISSION',
  /** Reviewer's marked-up file attached to a review. */
  REVIEW_ATTACHMENT = 'REVIEW_ATTACHMENT',
  /** Premises document of a project (admin), used by the AI pre-review. */
  PREMISES = 'PREMISES',
  /** Attachment of a Rollup Bot question: seen only by the person who sent it. */
  CHAT_ATTACHMENT = 'CHAT_ATTACHMENT',
  /** "Docs auxiliares" of a project (templates, premises): uploaded by the admin, downloaded by all. */
  AUX_DOC = 'AUX_DOC',
  /** File of a note in the "Fazer?" history of a PMTS (an .eml…): admin uploads, admin and PMO read. */
  PMO_NOTE = 'PMO_NOTE',
}

export enum FileStatus {
  UPLOADING = 'UPLOADING',
  READY = 'READY',
}

/**
 * A file in object storage (R2/S3). Bytes never pass through the API: the browser uploads parts
 * straight to the bucket with presigned URLs. Deletion is logical and admin-only.
 */
@Entity('files')
@Index('IDX_files_site_kind', ['siteId', 'kind'])
@Index('IDX_files_activity_revision', ['activityId', 'revision'])
@Index('UQ_files_storage_key', ['storageKey'], { unique: true })
@Index('IDX_files_chat_message', ['chatMessageId'])
@Index('IDX_files_aux_folder', ['projectId', 'auxFolderId'], { where: "kind = 'AUX_DOC'" })
@Index('IDX_files_pmo_note', ['pmoNoteId'])
@Check('CHK_files_size', 'size_bytes > 0')
@Check(
  'CHK_files_submission',
  `kind <> 'SUBMISSION' OR (activity_id IS NOT NULL AND revision IS NOT NULL)`,
)
@Check(
  'CHK_files_scope',
  `(kind IN ('PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC') AND project_id IS NOT NULL AND site_id IS NULL) OR (kind = 'PMO_NOTE' AND project_id IS NULL AND site_id IS NULL) OR (kind NOT IN ('PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC', 'PMO_NOTE') AND site_id IS NOT NULL)`,
)
@Check('CHK_files_pmo_note', `pmo_note_id IS NULL OR kind = 'PMO_NOTE'`)
@Check('CHK_files_aux_folder', `aux_folder_id IS NULL OR kind = 'AUX_DOC'`)
export class StoredFile extends BaseEntity {
  @Column({ type: 'enum', enum: FileKind, enumName: 'file_kind' })
  kind: FileKind;

  @Column({
    type: 'enum',
    enum: FileStatus,
    enumName: 'file_status',
    default: FileStatus.UPLOADING,
  })
  status: FileStatus;

  /** Null for PREMISES, CHAT_ATTACHMENT and AUX_DOC files, which belong to a project instead of a site. */
  @Column({ name: 'site_id', type: 'uuid', nullable: true })
  siteId: string | null;

  @ManyToOne(() => Site, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'site_id' })
  site?: Site | null;

  /** Set only for PREMISES, CHAT_ATTACHMENT and AUX_DOC files. */
  @Column({ name: 'project_id', type: 'uuid', nullable: true })
  projectId: string | null;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'project_id' })
  project?: Project | null;

  @Column({ name: 'activity_id', type: 'uuid', nullable: true })
  activityId: string | null;

  @ManyToOne(() => Activity, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'activity_id' })
  activity?: Activity | null;

  /** Activity revision the submission belongs to. */
  @Column({ type: 'int', nullable: true })
  revision: number | null;

  /** Review the attachment belongs to (phase 4). */
  /** Input package: named slot of the project (attachment field), null = "Outros". */
  @Column({ name: 'field_id', type: 'uuid', nullable: true })
  fieldId: string | null;

  @ManyToOne(() => AttachmentField, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'field_id' })
  field?: AttachmentField | null;

  @Column({ name: 'review_id', type: 'uuid', nullable: true })
  reviewId: string | null;

  /** CHAT_ATTACHMENT: the question it was sent with (null while not sent yet). */
  @Column({ name: 'chat_message_id', type: 'uuid', nullable: true })
  chatMessageId: string | null;

  @ManyToOne(() => ChatMessage, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'chat_message_id' })
  chatMessage?: ChatMessage | null;

  /** AUX_DOC: folder of the project's auxiliary documents it sits in (null = the project's root). */
  @Column({ name: 'aux_folder_id', type: 'uuid', nullable: true })
  auxFolderId: string | null;

  @ManyToOne(() => AuxFolder, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'aux_folder_id' })
  auxFolder?: AuxFolder | null;

  /** PMO_NOTE: the note of the "Fazer?" history it belongs to (null while the note is not saved). */
  @Column({ name: 'pmo_note_id', type: 'uuid', nullable: true })
  pmoNoteId: string | null;

  @ManyToOne(() => PmoSiteNote, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'pmo_note_id' })
  pmoNote?: PmoSiteNote | null;

  /** Partner company that uploaded it (null for the admin). */
  @Column({ name: 'partner_id', type: 'uuid', nullable: true })
  partnerId: string | null;

  @Column({ name: 'original_name', type: 'varchar', length: 255 })
  originalName: string;

  /** Download name: <SITE>_<DOC>_REVnn.<ext> for submissions, the original name otherwise. */
  @Column({ name: 'display_name', type: 'varchar', length: 255 })
  displayName: string;

  @Column({ type: 'varchar', length: 12 })
  extension: string;

  @Column({ name: 'content_type', type: 'varchar', length: 120 })
  contentType: string;

  @Column({
    name: 'size_bytes',
    type: 'bigint',
    transformer: { to: (v: number) => v, from: (v: string) => Number(v) },
  })
  sizeBytes: number;

  @Column({ name: 'storage_key', type: 'varchar', length: 400 })
  storageKey: string;

  /** Multipart upload id while UPLOADING. */
  @Column({ name: 'upload_id', type: 'varchar', length: 400, nullable: true })
  uploadId: string | null;

  @Column({ name: 'part_size', type: 'int', nullable: true })
  partSize: number | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'uploaded_at', type: 'timestamptz', nullable: true })
  uploadedAt: Date | null;

  @Column({ name: 'deleted_by', type: 'uuid', nullable: true })
  deletedBy: string | null;
}
