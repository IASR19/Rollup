import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { StoredFile } from '../../files/entities/stored-file.entity';

/**
 * A stored file already uploaded to the AI provider (Files API), reused while valid so repeated
 * Rollup Bot questions send the same premises (same ids, same prompt prefix: the cache hits).
 */
@Entity('ai_remote_files')
@Index('UQ_ai_remote_files_file', ['fileId'], { unique: true })
export class AiRemoteFile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'file_id', type: 'uuid' })
  fileId: string;

  @ManyToOne(() => StoredFile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'file_id' })
  file?: StoredFile;

  @Column({ name: 'remote_id', type: 'varchar', length: 120 })
  remoteId: string;

  /** When the provider deletes it; renewed (uploaded again) a little before. */
  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
