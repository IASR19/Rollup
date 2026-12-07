import { Column, Entity, Index, JoinColumn, ManyToOne, ValueTransformer } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Scope } from '../../catalog/entities/catalog.entities';
import { Project, Target } from '../../projects/entities/project.entities';

export enum StructureType {
  GREENFIELD = 'GREENFIELD',
  ROOFTOP = 'ROOFTOP',
}

/** numeric → number | null (pg returns numeric as string). */
const decimal: ValueTransformer = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v === null || v === undefined ? null : Number(v)),
};

/** Site stage (derived from the input package and the activities; cached for filtering). */
export const SiteStage = {
  DEMAND: 'DEMAND',
  PACKAGE_READY: 'PACKAGE_READY',
  /** `DELIV:<projectDeliverableId>` — first deliverable not yet sent to the client. */
  SENT_TO_CLIENT: 'SENT_TO_CLIENT',
  CLIENT_APPROVED: 'CLIENT_APPROVED',
} as const;

@Entity('sites')
@Index('UQ_sites_client_code', ['projectId', 'clientCode'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('IDX_sites_project_target', ['projectId', 'targetId'])
@Index('IDX_sites_project_scope', ['projectId', 'scopeId'])
@Index('IDX_sites_project_uf', ['projectId', 'uf'])
@Index('IDX_sites_project_region', ['projectId', 'region'])
@Index('IDX_sites_project_stage', ['projectId', 'stage'])
export class Site extends BaseEntity {
  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  /** Client's code (código de demanda). Import key together with the project. */
  @Column({ name: 'client_code', type: 'varchar', length: 60 })
  clientCode: string;

  /** Site acronym (sigla), used in file names. */
  @Column({ name: 'site_code', type: 'varchar', length: 40 })
  siteCode: string;

  @Column({ type: 'varchar', length: 160, nullable: true })
  name: string | null;

  @Column({ type: 'char', length: 2 })
  uf: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  city: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  region: string | null;

  @Column({
    name: 'structure_type',
    type: 'enum',
    enum: StructureType,
    enumName: 'site_structure_type',
    nullable: true,
  })
  structureType: StructureType | null;

  /** Tower company (detentora). */
  @Column({ name: 'tower_owner', type: 'varchar', length: 120, nullable: true })
  towerOwner: string | null;

  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: decimal })
  latitude: number | null;

  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: decimal })
  longitude: number | null;

  @Column({ name: 'scope_id', type: 'uuid', nullable: true })
  scopeId: string | null;

  @ManyToOne(() => Scope, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'scope_id' })
  scope?: Scope | null;

  /** Scope detail (e.g. technologies to activate). */
  @Column({ name: 'scope_detail', type: 'text', nullable: true })
  scopeDetail: string | null;

  @Column({ name: 'target_id', type: 'uuid', nullable: true })
  targetId: string | null;

  @ManyToOne(() => Target, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'target_id' })
  target?: Target | null;

  @Column({ name: 'demand_received_at', type: 'date', default: () => 'CURRENT_DATE' })
  demandReceivedAt: string;

  /** Input package (reference docs + survey photos) marked ready by the admin. */
  @Column({ name: 'input_package_ready_at', type: 'timestamptz', nullable: true })
  inputPackageReadyAt: Date | null;

  @Column({ type: 'varchar', length: 60, default: SiteStage.DEMAND })
  stage: string;

  @Column({ type: 'text', nullable: true })
  notes: string | null;
}
