import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { DeliverableType } from '../../catalog/entities/catalog.entities';

/** What unblocks the next deliverable of a site (e.g. PPI after Pré-Solução). */
export enum DependencyTrigger {
  INTERNAL_APPROVAL = 'INTERNAL_APPROVAL',
  CLIENT_APPROVAL = 'CLIENT_APPROVAL',
}

/** A contract: set of sites of one client. */
@Entity('projects')
@Index('UQ_projects_name', ['name'], { unique: true, where: 'deleted_at IS NULL' })
@Index('IDX_projects_active', ['active'])
export class Project extends BaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name: string;

  /** What partners see instead of the name/client when the project is confidential. */
  @Column({ type: 'varchar', length: 80 })
  nickname: string;

  @Column({ name: 'client_name', type: 'varchar', length: 120 })
  clientName: string;

  /** Equipment vendor (fabricante). */
  @Column({ name: 'vendor_name', type: 'varchar', length: 120, nullable: true })
  vendorName: string | null;

  @Column({ name: 'start_date', type: 'date', nullable: true })
  startDate: string | null;

  @Column({ name: 'end_date', type: 'date', nullable: true })
  endDate: string | null;

  @Column({ type: 'boolean', default: false })
  confidential: boolean;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({
    name: 'dependency_trigger',
    type: 'enum',
    enum: DependencyTrigger,
    enumName: 'project_dependency_trigger',
    default: DependencyTrigger.INTERNAL_APPROVAL,
  })
  dependencyTrigger: DependencyTrigger;

  @Column({ type: 'text', nullable: true })
  notes: string | null;
}

/** Ordered pipeline of deliverables of a project, with the SLA of each one. */
@Entity('project_deliverables')
@Index('UQ_project_deliverables_type', ['projectId', 'deliverableTypeId'], { unique: true })
@Check('CHK_project_deliverables_sla', 'sla_business_days BETWEEN 1 AND 365')
@Check('CHK_project_deliverables_position', 'position >= 0')
@Check('CHK_project_deliverables_price', 'price_cents BETWEEN 0 AND 100000000')
export class ProjectDeliverable extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ name: 'deliverable_type_id', type: 'uuid' })
  deliverableTypeId: string;

  @ManyToOne(() => DeliverableType, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'deliverable_type_id' })
  deliverableType?: DeliverableType;

  @Column({ type: 'int' })
  position: number;

  @Column({ name: 'sla_business_days', type: 'int', default: 5 })
  slaBusinessDays: number;

  /** Paid to the executor per document approved by the client, in cents (0 = not set). */
  @Column({ name: 'price_cents', type: 'int', default: 0 })
  priceCents: number;

  /** Whether the first delivery of this deliverable requires the AI pre-review. */
  @Column({ name: 'ai_review_enabled', type: 'boolean', default: false })
  aiReviewEnabled: boolean;

  /**
   * Runs alongside the step before it: both wait for the same earlier step (e.g. PPI and BOQ both
   * released by the Pré-Solução). Ignored on the first step.
   */
  @Column({ name: 'parallel_with_previous', type: 'boolean', default: false })
  parallelWithPrevious: boolean;
}

/** Delivery month agreed with the client (meta). */
@Entity('targets')
@Index('UQ_targets_month', ['projectId', 'month'], { unique: true })
@Check('CHK_targets_month', `month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)
export class Target extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  /** YYYY-MM */
  @Column({ type: 'char', length: 7 })
  month: string;
}

/** Rejection categories of a project (energia, estrutura, equipamento…). */
@Entity('rejection_categories')
@Index('UQ_rejection_categories_name', ['projectId', 'name'], { unique: true })
export class RejectionCategory extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}

/**
 * Named slot of the input package of a project ("Projeto antigo", "TSSR", "Pasta de fotos"…):
 * the admin files each attachment under one so the executor finds it by name.
 */
@Entity('attachment_fields')
@Index('UQ_attachment_fields_name', ['projectId', 'name'], { unique: true })
export class AttachmentField extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}

/** Review checklist item for one deliverable type of a project. */
@Entity('checklist_items')
@Index('IDX_checklist_items_project_type', ['projectId', 'deliverableTypeId'])
export class ChecklistItem extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ name: 'deliverable_type_id', type: 'uuid' })
  deliverableTypeId: string;

  @ManyToOne(() => DeliverableType, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'deliverable_type_id' })
  deliverableType?: DeliverableType;

  @Column({ type: 'varchar', length: 240 })
  label: string;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ type: 'boolean', default: true })
  active: boolean;
}

/**
 * Pipeline of a project created without one: the pre-solution flow. PPI and BOQ both wait for the
 * Pré-Solução (BOQ in parallel with the PPI). A code missing from the catalog is left out.
 */
export const DEFAULT_PIPELINE: readonly {
  code: string;
  slaBusinessDays: number;
  parallelWithPrevious?: boolean;
}[] = [
  { code: 'PRE-SOLUCAO', slaBusinessDays: 5 },
  { code: 'PPI', slaBusinessDays: 10 },
  { code: 'BOQ', slaBusinessDays: 10, parallelWithPrevious: true },
];

export const DEFAULT_REJECTION_CATEGORIES = [
  'Energia',
  'Estrutura',
  'Equipamento',
  'Transmissão',
  'Desenho',
  'Preenchimento',
  'Outro',
];
