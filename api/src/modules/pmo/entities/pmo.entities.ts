import { Check, Column, Entity, Index, JoinColumn, ManyToOne, ValueTransformer } from 'typeorm';

import { BaseEntity } from '../../../common/entities/base.entity';
import { Project } from '../../projects/entities/project.entities';
import { Site } from '../../sites/entities/site.entity';

/** numeric → number | null (pg returns numeric as string). */
const decimal: ValueTransformer = {
  to: (v: number | null | undefined) => v,
  from: (v: string | null) => (v === null || v === undefined ? null : Number(v)),
};

/** One upload of the PMO spreadsheet (history and counts). */
@Entity('pmo_imports')
export class PmoImport extends BaseEntity {
  @Column({ name: 'file_name', type: 'varchar', length: 200 })
  fileName: string;

  @Column({ type: 'int' })
  total: number;

  @Column({ type: 'int' })
  added: number;

  @Column({ type: 'int' })
  changed: number;

  @Column({ type: 'int' })
  unchanged: number;

  /** PMTS of earlier imports that are not in this sheet any more. */
  @Column({ type: 'int' })
  removed: number;
}

/** Scope of the PMTS as the PMO describes it (what will be installed and done). */
export interface PmoScope {
  intervention?: string;
  workType?: string;
  pmtsType?: string;
  category?: string;
  technology?: string;
  frequencies?: string;
  /** Derived: final technologies minus what the work installs. */
  existingTechnologies?: string;
  finalTechnologies?: string;
  structure?: string;
  cabinet?: string;
  transport?: string;
  objective?: string;
  program?: string;
}

/**
 * Latest state of one PMTS (the client's site id) in the PMO spreadsheet. `dataHash` covers what
 * matters to the project (site data, stage, purchase orders, scope); the daily counters (days in
 * the stage, light) are refreshed without counting as a change.
 */
@Entity('pmo_sites')
@Index('UQ_pmo_sites_pmts', ['pmts'], { unique: true, where: 'deleted_at IS NULL' })
@Index('IDX_pmo_sites_meta', ['metaMonth'])
@Index('IDX_pmo_sites_stage', ['stage'])
@Check('CHK_pmo_sites_meta', `meta_month IS NULL OR meta_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)
export class PmoSite extends BaseEntity {
  @Column({ type: 'varchar', length: 60 })
  pmts: string;

  /** SN (new site) or AS (existing site). */
  @Column({ type: 'varchar', length: 2, nullable: true })
  kind: string | null;

  @Column({ name: 'site_code', type: 'varchar', length: 40, nullable: true })
  siteCode: string | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  name: string | null;

  @Column({ type: 'varchar', length: 2, nullable: true })
  uf: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  city: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  region: string | null;

  @Column({ name: 'tower_owner', type: 'varchar', length: 120, nullable: true })
  towerOwner: string | null;

  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: decimal })
  latitude: number | null;

  @Column({ type: 'numeric', precision: 9, scale: 6, nullable: true, transformer: decimal })
  longitude: number | null;

  /** Month of the goal (meta) set by the PMO, YYYY-MM. */
  @Column({ name: 'meta_month', type: 'char', length: 7, nullable: true })
  metaMonth: string | null;

  /** Current stage of the rollout pipeline (e.g. "10.WR PENDENTE"). */
  @Column({ type: 'varchar', length: 60, nullable: true })
  stage: string | null;

  /** Stage light (red/yellow/green) and days in the current stage; refreshed daily. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  light: string | null;

  @Column({ name: 'days_in_stage', type: 'int', nullable: true })
  daysInStage: number | null;

  /** Rollout wave the PMTS belongs to. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  reference: string | null;

  /** Company in charge of the engineering project. */
  @Column({ name: 'project_vendor', type: 'varchar', length: 120, nullable: true })
  projectVendor: string | null;

  /** Purchase order status per service: OK, NOK or null (not informed). */
  @Column({ name: 'po_equipment', type: 'varchar', length: 3, nullable: true })
  poEquipment: string | null;

  @Column({ name: 'po_survey', type: 'varchar', length: 3, nullable: true })
  poSurvey: string | null;

  @Column({ name: 'po_project', type: 'varchar', length: 3, nullable: true })
  poProject: string | null;

  @Column({ name: 'po_installer', type: 'varchar', length: 3, nullable: true })
  poInstaller: string | null;

  @Column({ name: 'po_integrator', type: 'varchar', length: 3, nullable: true })
  poIntegrator: string | null;

  @Column({ type: 'jsonb' })
  scope: PmoScope;

  @Column({ name: 'data_hash', type: 'char', length: 32 })
  dataHash: string;

  /** Last import that changed something that matters (or added the PMTS). */
  @Column({ name: 'changed_at', type: 'timestamptz' })
  changedAt: Date;

  /** False once a newer sheet no longer lists the PMTS. */
  @Column({ name: 'in_sheet', type: 'boolean', default: true })
  inSheet: boolean;

  @Column({ name: 'last_import_id', type: 'uuid' })
  lastImportId: string;

  @ManyToOne(() => PmoImport, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'last_import_id' })
  lastImport?: PmoImport;
}

/**
 * A PMTS brought into a project: which site it became and what the PMO said when it was last
 * pulled. A newer sheet with a different hash means "has an update to pull".
 */
@Entity('pmo_site_links')
@Index('UQ_pmo_site_links', ['pmoSiteId', 'projectId'], {
  unique: true,
  where: 'deleted_at IS NULL',
})
@Index('IDX_pmo_site_links_site', ['siteId'])
export class PmoSiteLink extends BaseEntity {
  @Column({ name: 'pmo_site_id', type: 'uuid' })
  pmoSiteId: string;

  @ManyToOne(() => PmoSite, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pmo_site_id' })
  pmoSite?: PmoSite;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'project_id' })
  project?: Project;

  @Column({ name: 'site_id', type: 'uuid' })
  siteId: string;

  @ManyToOne(() => Site, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'site_id' })
  site?: Site;

  @Column({ name: 'synced_hash', type: 'char', length: 32 })
  syncedHash: string;

  @Column({ name: 'synced_at', type: 'timestamptz' })
  syncedAt: Date;

  /** The PMO data as pulled (to show what changed since). */
  @Column({ type: 'jsonb' })
  snapshot: Record<string, unknown>;
}
