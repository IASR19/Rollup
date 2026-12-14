import { Check, Column, Entity, Index, JoinColumn, ManyToOne, ValueTransformer } from 'typeorm';

import { BaseEntity, ImmutableEntity } from '../../../common/entities/base.entity';
import { Project } from '../../projects/entities/project.entities';
import { Site } from '../../sites/entities/site.entity';
import { User } from '../../users/entities/user.entity';
import type { ExecutiveProject, PmoScope, WorkDecision, WorkNoteKind } from '../pmo.rules';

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
@Check('CHK_pmo_sites_executive_project', `executive_project IN ('TO_CHECK', 'MISSING', 'HAVE')`)
@Check('CHK_pmo_sites_work_decision', `work_decision IN ('DO', 'SKIP')`)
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

  /** What is left for us (NEXT_STEPS), from the sheet's validations and stage. */
  @Column({ name: 'next_step', type: 'varchar', length: 20, nullable: true })
  nextStep: string | null;

  /** What will be done on the site, as the sheet says (see SCOPE_GROUPS). */
  @Column({ type: 'jsonb' })
  scope: PmoScope;

  // Panel only (filters and the esteira, like the sheet's Painel); refreshed on every import
  // without counting as a change for the project.

  /** Listed in the sheet's SN or AS tab (what its Painel counts). Null: imported before this. */
  @Column({ name: 'in_panel', type: 'boolean', nullable: true })
  inPanel: boolean | null;

  /** Year the PMTS is classified in (PMO_CLASSIFICACAO, the "Ano" of the Painel). */
  @Column({ name: 'project_year', type: 'varchar', length: 10, nullable: true })
  projectYear: string | null;

  /** Budget or overbooking (PMO_ROLLOUT_OVBK). */
  @Column({ type: 'varchar', length: 40, nullable: true })
  ovbk: string | null;

  @Column({ name: 'survey_vendor', type: 'varchar', length: 120, nullable: true })
  surveyVendor: string | null;

  @Column({ name: 'installer_vendor', type: 'varchar', length: 120, nullable: true })
  installerVendor: string | null;

  /** Rollout status of the work (fired, frozen, blocked). */
  @Column({ name: 'rollout_status', type: 'varchar', length: 60, nullable: true })
  rolloutStatus: string | null;

  /** The sheet's validations: WR sent, WR approved, PPI validated (null: not informed). */
  @Column({ name: 'wr_sent', type: 'boolean', nullable: true })
  wrSent: boolean | null;

  @Column({ name: 'wr_approved', type: 'boolean', nullable: true })
  wrApproved: boolean | null;

  @Column({ name: 'ppi_done', type: 'boolean', nullable: true })
  ppiDone: boolean | null;

  /**
   * Ours, not the sheet's (no import touches it): TO_CHECK (nobody looked yet), MISSING (looked,
   * it does not exist: ask the client for it) or HAVE (in hand). Marked while the PMTS waits for
   * our Pré-Solução.
   */
  @Column({ name: 'executive_project', type: 'varchar', length: 10, default: 'TO_CHECK' })
  executiveProject: ExecutiveProject;

  /** Who marked it last, and when. */
  @Column({ name: 'executive_project_at', type: 'timestamptz', nullable: true })
  executiveProjectAt: Date | null;

  @Column({ name: 'executive_project_by', type: 'uuid', nullable: true })
  executiveProjectBy: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'executive_project_by' })
  executiveProjectUser?: User;

  /**
   * Ours, not the sheet's: "Fazer?" — DO (the default) or SKIP (we will not do this PMTS). The
   * reason and what came after (e-mails…) live in pmo_site_notes.
   */
  @Column({ name: 'work_decision', type: 'varchar', length: 4, default: 'DO' })
  workDecision: WorkDecision;

  /** Who decided last, and when (null: never touched). */
  @Column({ name: 'work_decision_at', type: 'timestamptz', nullable: true })
  workDecisionAt: Date | null;

  @Column({ name: 'work_decision_by', type: 'uuid', nullable: true })
  workDecisionBy: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'work_decision_by' })
  workDecisionUser?: User;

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

/**
 * History of the "Fazer?" of a PMTS: each change of the decision (SKIP with its reason, DO when it
 * comes back) and every note added later (an e-mail that came after…), with files (PMO_NOTE).
 * Append-only.
 */
@Entity('pmo_site_notes')
@Index('IDX_pmo_site_notes_site', ['pmoSiteId', 'createdAt'])
@Check('CHK_pmo_site_notes_kind', `kind IN ('SKIP', 'DO', 'NOTE')`)
export class PmoSiteNote extends ImmutableEntity {
  @Column({ name: 'pmo_site_id', type: 'uuid' })
  pmoSiteId: string;

  @ManyToOne(() => PmoSite, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'pmo_site_id' })
  pmoSite?: PmoSite;

  /** SKIP: marked "Não fazer" (text = the reason); DO: back to "Fazer"; NOTE: added to the history. */
  @Column({ type: 'varchar', length: 4 })
  kind: WorkNoteKind;

  @Column({ type: 'text', nullable: true })
  text: string | null;

  /** Who said it (e.g. the client's contact), as typed; who registered it is created_by. */
  @Column({ name: 'said_by', type: 'varchar', length: 120, nullable: true })
  saidBy: string | null;

  /** When it was said (local calendar date); null: not informed. */
  @Column({ name: 'said_on', type: 'date', nullable: true })
  saidOn: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  creator?: User;
}
