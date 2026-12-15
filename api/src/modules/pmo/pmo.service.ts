import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { paginate } from '../../common/dto/pagination.dto';
import { BusinessException, ResourceNotFoundException } from '../../common/exceptions';
import { AppClsStore } from '../../common/types/cls-user';
import { withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { ProjectsService } from '../projects/projects.service';
import { normalizeKey } from '../sites/site-import.parser';
import { SiteImportService } from '../sites/site-import.service';
import { escapeLike } from '../sites/sites.service';
import {
  PmoExecutiveProjectDto,
  PmoFilterQuery,
  PmoImportDto,
  PmoOverviewQuery,
  PmoPullDto,
  PmoRowDto,
  PmoSlicerQuery,
  PmoStatus,
} from './dto/pmo.dto';
import {
  ExecutiveProject,
  existingTechnologies,
  NextStep,
  nextStepOf,
  PMO_FIELD_LABEL,
  PmoScope,
  SCOPE_KEYS,
  SCOPE_LABEL,
  scopeDetail,
  searchTerms,
  solutionPast,
  WorkDecision,
} from './pmo.rules';
import {
  BOARD_DOC_KEYS,
  boardColumn,
  boardJoinSql,
  internalOf,
  InternalStatus,
  rankOf,
} from './pmo-board';
import { EsteiraKind, esteiraOf, EsteiraRow } from './pmo-esteira';
import { OVERVIEW_GROUPS, OverviewGroup, overviewOf, OverviewRow } from './pmo-overview';
import { BLANK, panelOf, PanelRow } from './pmo-panel';

/** Catalog code of the Pré-Solução document (the WR of the sheet). */
const PRE_SOLUTION_CODE = 'PRE-SOLUCAO';
/** Catalog code of the PPI document. */
const PPI_CODE = 'PPI';

/** Fields that make a "change" of a PMTS (and go into the pulled snapshot). */
interface PmoData {
  kind: string | null;
  siteCode: string | null;
  name: string | null;
  uf: string | null;
  city: string | null;
  region: string | null;
  towerOwner: string | null;
  latitude: number | null;
  longitude: number | null;
  metaMonth: string | null;
  stage: string | null;
  nextStep: NextStep | null;
  reference: string | null;
  projectVendor: string | null;
  poEquipment: string | null;
  poSurvey: string | null;
  poProject: string | null;
  poInstaller: string | null;
  poIntegrator: string | null;
  scope: PmoScope;
}

interface PmoRow {
  id: string;
  pmts: string;
  kind: string | null;
  site_code: string | null;
  name: string | null;
  uf: string | null;
  city: string | null;
  region: string | null;
  tower_owner: string | null;
  latitude: string | null;
  longitude: string | null;
  meta_month: string | null;
  stage: string | null;
  next_step: NextStep | null;
  light: string | null;
  days_in_stage: number | null;
  reference: string | null;
  project_vendor: string | null;
  po_equipment: string | null;
  po_survey: string | null;
  po_project: string | null;
  po_installer: string | null;
  po_integrator: string | null;
  scope: PmoScope;
  in_panel: boolean | null;
  project_year: string | null;
  ovbk: string | null;
  survey_vendor: string | null;
  installer_vendor: string | null;
  executive_project: ExecutiveProject;
  executive_project_at: Date | null;
  executive_project_by_name: string | null;
  work_decision: WorkDecision;
  work_decision_at: Date | null;
  work_decision_by_name: string | null;
  work_notes: number;
  wr_rank: number | null;
  ppi_rank: number | null;
  boq_rank: number | null;
  data_hash: string;
  changed_at: Date;
  in_sheet: boolean;
  status: PmoStatus | null;
  site_id: string | null;
  snapshot: Partial<PmoData> | null;
  projects: { id: string; name: string }[] | null;
}

const SORT_SQL: Record<string, string> = {
  pmts: 'p.pmts',
  meta: 'p.meta_month',
  stage: 'p.stage',
  days: 'p.days_in_stage',
  changed: 'p.changed_at',
};

const PO_KEYS = [
  ['equipment', 'po_equipment'],
  ['survey', 'po_survey'],
  ['project', 'po_project'],
  ['installer', 'po_installer'],
  ['integrator', 'po_integrator'],
] as const;

/** Filters of the status interno, by document. */
const BOARD_FILTER = { wr: 'boardWr', ppi: 'boardPpi', boq: 'boardBoq' } as const;

const n = (v: unknown) => (v === undefined || v === null ? null : v);

function dataOf(row: PmoRowDto): PmoData {
  const scope: PmoScope = {};
  for (const key of SCOPE_KEYS) {
    const value = key === 'existingTechnologies' ? undefined : (row as PmoScope)[key];
    if (value) scope[key] = value;
  }
  const existing = existingTechnologies({ kind: row.kind, ...scope });
  if (existing) scope.existingTechnologies = existing;
  return {
    kind: n(row.kind) as string | null,
    siteCode: n(row.siteCode) as string | null,
    name: n(row.name) as string | null,
    uf: row.uf ? row.uf.toUpperCase() : null,
    city: n(row.city) as string | null,
    region: n(row.region) as string | null,
    towerOwner: n(row.towerOwner) as string | null,
    latitude: row.latitude === undefined ? null : Math.round(row.latitude * 1e6) / 1e6,
    longitude: row.longitude === undefined ? null : Math.round(row.longitude * 1e6) / 1e6,
    metaMonth: n(row.metaMonth) as string | null,
    stage: n(row.stage) as string | null,
    nextStep: nextStepOf(row),
    reference: n(row.reference) as string | null,
    projectVendor: n(row.projectVendor) as string | null,
    poEquipment: n(row.poEquipment) as string | null,
    poSurvey: n(row.poSurvey) as string | null,
    poProject: n(row.poProject) as string | null,
    poInstaller: n(row.poInstaller) as string | null,
    poIntegrator: n(row.poIntegrator) as string | null,
    scope,
  };
}

function dataOfRow(r: PmoRow): PmoData {
  return {
    kind: r.kind,
    siteCode: r.site_code,
    name: r.name,
    uf: r.uf,
    city: r.city,
    region: r.region,
    towerOwner: r.tower_owner,
    latitude: r.latitude === null ? null : Number(r.latitude),
    longitude: r.longitude === null ? null : Number(r.longitude),
    metaMonth: r.meta_month,
    stage: r.stage,
    nextStep: r.next_step,
    reference: r.reference,
    projectVendor: r.project_vendor,
    poEquipment: r.po_equipment,
    poSurvey: r.po_survey,
    poProject: r.po_project,
    poInstaller: r.po_installer,
    poIntegrator: r.po_integrator,
    scope: r.scope ?? {},
  };
}

/** Stable JSON (sorted keys) so the same data always gives the same hash. */
function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`)
    .join(',')}}`;
}

export function hashOf(data: PmoData): string {
  return createHash('md5').update(stable(data)).digest('hex');
}

/** Labels of what changed between the pulled snapshot and the sheet today (scope field by field). */
function changesOf(snapshot: Partial<PmoData> | null, now: PmoData): string[] {
  if (!snapshot) return [];
  const out: string[] = [];
  for (const k of Object.keys(PMO_FIELD_LABEL) as (keyof PmoData)[]) {
    if (k === 'scope') {
      const before = snapshot.scope ?? {};
      for (const key of SCOPE_KEYS)
        if ((before[key] ?? null) !== (now.scope[key] ?? null))
          out.push(`Escopo: ${SCOPE_LABEL[key].toLowerCase()}`);
    } else if (stable(snapshot[k] ?? null) !== stable(now[k] ?? null)) out.push(PMO_FIELD_LABEL[k]);
  }
  return out;
}

/**
 * PMO spreadsheet panel (admin only): each import keeps the latest state of every PMTS, the panel
 * shows the numbers, and the admin brings chosen PMTS into a project as sites (and later pulls only
 * those whose data changed since).
 */
@Injectable()
export class PmoService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly cls: ClsService<AppClsStore>,
    private readonly audit: AuditService,
    private readonly projects: ProjectsService,
    private readonly importer: SiteImportService,
  ) {}

  private actorId(): string | null {
    return this.cls.isActive() ? (this.cls.get('user')?.id ?? null) : null;
  }

  async import(dto: PmoImportDto) {
    const actorId = this.actorId();
    // The last line wins when the sheet repeats a PMTS.
    const byPmts = new Map<string, PmoRowDto>();
    const repeated = new Set<string>();
    for (const row of dto.rows) {
      if (byPmts.has(row.pmts)) repeated.add(row.pmts);
      byPmts.set(row.pmts, row);
    }
    const records = [...byPmts.values()].map((row) => {
      const data = dataOf(row);
      return { pmts: row.pmts, data, hash: hashOf(data), row };
    });

    return withTransaction(this.ds, async (manager) => {
      await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended('pmo:import', 0))`);
      const current: { pmts: string; data_hash: string; in_sheet: boolean }[] = await manager.query(
        `SELECT pmts, data_hash, in_sheet FROM pmo_sites WHERE deleted_at IS NULL AND pmts = ANY($1)`,
        [[...byPmts.keys()]],
      );
      const known = new Map(current.map((c) => [c.pmts, c]));
      let added = 0;
      let changed = 0;
      for (const r of records) {
        const before = known.get(r.pmts);
        if (!before) added++;
        else if (before.data_hash !== r.hash || !before.in_sheet) changed++;
      }
      const unchanged = records.length - added - changed;

      const [imp]: { id: string }[] = await manager.query(
        `INSERT INTO pmo_imports (file_name, total, added, changed, unchanged, removed, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, 0, $6, $6) RETURNING id`,
        [dto.fileName, records.length, added, changed, unchanged, actorId],
      );

      const payload = records.map(({ pmts, data, hash, row }) => ({
        pmts,
        kind: data.kind,
        site_code: data.siteCode,
        name: data.name,
        uf: data.uf,
        city: data.city,
        region: data.region,
        tower_owner: data.towerOwner,
        latitude: data.latitude,
        longitude: data.longitude,
        meta_month: data.metaMonth,
        stage: data.stage,
        next_step: data.nextStep,
        light: row.light ?? null,
        days_in_stage: row.daysInStage ?? null,
        reference: data.reference,
        project_vendor: data.projectVendor,
        po_equipment: data.poEquipment,
        po_survey: data.poSurvey,
        po_project: data.poProject,
        po_installer: data.poInstaller,
        po_integrator: data.poIntegrator,
        scope: data.scope,
        // Panel only: refreshed without counting as a change.
        in_panel: row.inPanel ?? null,
        project_year: row.projectYear ?? null,
        ovbk: row.ovbk ?? null,
        survey_vendor: row.surveyVendor ?? null,
        installer_vendor: row.installerVendor ?? null,
        rollout_status: row.rolloutStatus ?? null,
        wr_sent: row.wrSent ?? null,
        wr_approved: row.wrApproved ?? null,
        ppi_done: row.ppiDone ?? null,
        data_hash: hash,
      }));
      await manager.query(
        `INSERT INTO pmo_sites (pmts, kind, site_code, name, uf, city, region, tower_owner, latitude, longitude,
                                meta_month, stage, next_step, light, days_in_stage, reference, project_vendor, po_equipment,
                                po_survey, po_project, po_installer, po_integrator, scope, in_panel, project_year, ovbk,
                                survey_vendor, installer_vendor, rollout_status, wr_sent, wr_approved, ppi_done,
                                data_hash, changed_at, in_sheet, last_import_id, created_by, updated_by)
         SELECT r.pmts, r.kind, r.site_code, r.name, r.uf, r.city, r.region, r.tower_owner, r.latitude, r.longitude,
                r.meta_month, r.stage, r.next_step, r.light, r.days_in_stage, r.reference, r.project_vendor, r.po_equipment,
                r.po_survey, r.po_project, r.po_installer, r.po_integrator, r.scope, r.in_panel, r.project_year, r.ovbk,
                r.survey_vendor, r.installer_vendor, r.rollout_status, r.wr_sent, r.wr_approved, r.ppi_done,
                r.data_hash, now(), true, $2, $3, $3
           FROM jsonb_to_recordset($1::jsonb) AS r(pmts text, kind text, site_code text, name text, uf text,
                city text, region text, tower_owner text, latitude numeric, longitude numeric, meta_month text,
                stage text, next_step text, light text, days_in_stage int, reference text, project_vendor text,
                po_equipment text, po_survey text, po_project text, po_installer text, po_integrator text,
                scope jsonb, in_panel boolean, project_year text, ovbk text, survey_vendor text,
                installer_vendor text, rollout_status text, wr_sent boolean, wr_approved boolean,
                ppi_done boolean, data_hash text)
         ON CONFLICT (pmts) WHERE deleted_at IS NULL DO UPDATE SET
                kind = EXCLUDED.kind, site_code = EXCLUDED.site_code, name = EXCLUDED.name, uf = EXCLUDED.uf,
                city = EXCLUDED.city, region = EXCLUDED.region, tower_owner = EXCLUDED.tower_owner,
                latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude, meta_month = EXCLUDED.meta_month,
                stage = EXCLUDED.stage, next_step = EXCLUDED.next_step, light = EXCLUDED.light, days_in_stage = EXCLUDED.days_in_stage,
                reference = EXCLUDED.reference, project_vendor = EXCLUDED.project_vendor,
                po_equipment = EXCLUDED.po_equipment, po_survey = EXCLUDED.po_survey,
                po_project = EXCLUDED.po_project, po_installer = EXCLUDED.po_installer,
                po_integrator = EXCLUDED.po_integrator, scope = EXCLUDED.scope,
                in_panel = EXCLUDED.in_panel, project_year = EXCLUDED.project_year, ovbk = EXCLUDED.ovbk,
                survey_vendor = EXCLUDED.survey_vendor, installer_vendor = EXCLUDED.installer_vendor,
                rollout_status = EXCLUDED.rollout_status, wr_sent = EXCLUDED.wr_sent,
                wr_approved = EXCLUDED.wr_approved, ppi_done = EXCLUDED.ppi_done,
                changed_at = CASE WHEN pmo_sites.data_hash <> EXCLUDED.data_hash OR NOT pmo_sites.in_sheet
                                  THEN now() ELSE pmo_sites.changed_at END,
                data_hash = EXCLUDED.data_hash, in_sheet = true, last_import_id = EXCLUDED.last_import_id,
                updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [JSON.stringify(payload), imp.id, actorId],
      );
      // PMTS that left the sheet stay in the panel, marked, and their project sites are untouched.
      // UPDATE … RETURNING comes back as [rows, count] from the driver.
      const [gone]: [{ id: string }[], number] = await manager.query(
        `UPDATE pmo_sites SET in_sheet = false, updated_at = now(), updated_by = $2
          WHERE deleted_at IS NULL AND in_sheet AND last_import_id <> $1 RETURNING id`,
        [imp.id, actorId],
      );
      await manager.query(`UPDATE pmo_imports SET removed = $2 WHERE id = $1`, [
        imp.id,
        gone.length,
      ]);
      const summary = {
        total: records.length,
        added,
        changed,
        unchanged,
        removed: gone.length,
        repeated: [...repeated].sort(),
      };
      await this.audit.record(
        'pmo.import',
        'pmo_import',
        imp.id,
        { fileName: dto.fileName, ...summary, repeated: repeated.size },
        manager,
      );
      return { id: imp.id, ...summary };
    });
  }

  async imports() {
    const rows: {
      id: string;
      file_name: string;
      total: number;
      added: number;
      changed: number;
      unchanged: number;
      removed: number;
      created_at: Date;
      user_name: string | null;
    }[] = await this.ds.query(
      `SELECT i.id, i.file_name, i.total, i.added, i.changed, i.unchanged, i.removed, i.created_at,
              u.name AS user_name
         FROM pmo_imports i LEFT JOIN users u ON u.id = i.created_by
        WHERE i.deleted_at IS NULL ORDER BY i.created_at DESC LIMIT 20`,
    );
    return rows.map((r) => ({
      id: r.id,
      fileName: r.file_name,
      total: r.total,
      added: r.added,
      changed: r.changed,
      unchanged: r.unchanged,
      removed: r.removed,
      createdAt: r.created_at,
      by: r.user_name,
    }));
  }

  /**
   * FROM + WHERE of the panel. With a project, each PMTS gets its status there: NEW (not a site
   * of the project), UPDATED (the sheet changed since it was last pulled, or the site exists but
   * was never pulled) or SYNCED.
   */
  private filter(
    q: PmoFilterQuery,
    skip: { meta?: boolean; status?: boolean } = {},
    withBoard = false,
  ) {
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    let from = 'pmo_sites p';
    let status = 'NULL::text';
    const project = q.projectId ? p(q.projectId) : null;
    if (project) {
      from += ` LEFT JOIN sites s ON s.project_id = ${project} AND s.client_code = p.pmts AND s.deleted_at IS NULL
                LEFT JOIN pmo_site_links l ON l.pmo_site_id = p.id AND l.project_id = ${project} AND l.deleted_at IS NULL`;
      status = `CASE WHEN s.id IS NULL THEN 'NEW'
                     WHEN l.id IS NOT NULL AND l.site_id = s.id AND l.synced_hash = p.data_hash THEN 'SYNCED'
                     ELSE 'UPDATED' END`;
    }
    // The status interno comes from the board: joined only when shown or filtered (costly).
    const board = withBoard || BOARD_DOC_KEYS.some((doc) => q[BOARD_FILTER[doc]]);
    if (board) from += ` ${boardJoinSql(project)}`;
    const where = ['p.deleted_at IS NULL'];
    const inSheet = q.inSheet ?? 'yes';
    if (inSheet === 'yes') where.push('p.in_sheet');
    else if (inSheet === 'no') where.push('NOT p.in_sheet');
    for (const doc of BOARD_DOC_KEYS) {
      const value = q[BOARD_FILTER[doc]];
      if (!value) continue;
      where.push(
        value === 'none'
          ? `${boardColumn(doc)} IS NULL`
          : `${boardColumn(doc)} = ${p(rankOf(value as InternalStatus))}`,
      );
    }
    // Imports from before the SN/AS tabs were read (null) count as in the panel.
    if ((q.cut ?? 'panel') === 'panel') where.push('p.in_panel IS NOT FALSE');
    const terms = searchTerms(q.search);
    if (terms.length) {
      const any = `ANY(${p(terms.map((t) => `%${escapeLike(t)}%`))}::text[])`;
      where.push(
        `(p.pmts ILIKE ${any} OR p.site_code ILIKE ${any} OR p.name ILIKE ${any} OR p.city ILIKE ${any})`,
      );
    }
    const eq: [keyof PmoFilterQuery, string][] = [
      ['kind', 'p.kind'],
      ['stage', 'p.stage'],
      ['reference', 'p.reference'],
      ['light', 'p.light'],
      ['pmtsType', `p.scope->>'pmtsType'`],
    ];
    for (const [key, column] of eq) {
      const value = q[key];
      if (typeof value === 'string' && value) where.push(`${column} = ${p(value)}`);
    }
    // The Painel's slicers: any of the values clicked; "none" is the empty cell.
    const anyOf = (column: string, values?: string[]) => {
      if (!values?.length) return;
      const named = values.filter((v) => v !== BLANK);
      const parts = named.length ? [`${column} = ANY(${p(named)}::text[])`] : [];
      if (values.includes(BLANK)) parts.push(`${column} IS NULL`);
      where.push(`(${parts.join(' OR ')})`);
    };
    anyOf('p.region', q.region);
    anyOf('p.uf', q.uf);
    anyOf('p.project_year', q.projectYear);
    if (!skip.meta) anyOf('p.meta_month', q.metaMonth);
    anyOf('p.ovbk', q.ovbk);
    anyOf('p.survey_vendor', q.surveyVendor);
    anyOf('p.project_vendor', q.projectVendor);
    anyOf('p.installer_vendor', q.installerVendor);
    if (q.nextStep)
      where.push(q.nextStep === 'none' ? 'p.next_step IS NULL' : `p.next_step = ${p(q.nextStep)}`);
    if (q.poProject)
      where.push(
        q.poProject === 'none' ? 'p.po_project IS NULL' : `p.po_project = ${p(q.poProject)}`,
      );
    // The mark only matters while the PMTS waits for our Pré-Solução (the list shows it only then).
    if (q.work) where.push(`p.work_decision = ${p(q.work)}`);
    if (q.executiveProject)
      where.push(`p.next_step = 'SOLUTION' AND p.executive_project = ${p(q.executiveProject)}`);
    if (q.recent)
      where.push(
        `p.changed_at >= (SELECT max(created_at) FROM pmo_imports WHERE deleted_at IS NULL)`,
      );
    if (q.status && q.projectId && !skip.status) where.push(`(${status}) = ${p(q.status)}`);
    return { from, where: where.join(' AND '), params, status, board };
  }

  async summary(q: PmoFilterQuery) {
    if (q.projectId) await this.projects.ensureExists(q.projectId);
    const f = this.filter(q);
    const months = this.filter(q, { meta: true });
    const statuses = this.filter(q, { status: true });
    const group = (column: string) =>
      this.ds.query<{ key: string | null; total: number; sn: number; as: number }[]>(
        `SELECT ${column} AS key, COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE p.kind = 'SN')::int AS sn, COUNT(*) FILTER (WHERE p.kind = 'AS')::int AS as
           FROM ${f.from} WHERE ${f.where} GROUP BY 1 ORDER BY 1 NULLS LAST`,
        f.params,
      );
    const poSql = PO_KEYS.map(
      ([key, col]) =>
        `COUNT(*) FILTER (WHERE p.${col} = 'OK')::int AS "${key}_ok",
         COUNT(*) FILTER (WHERE p.${col} = 'NOK')::int AS "${key}_nok",
         COUNT(*) FILTER (WHERE p.${col} IS NULL)::int AS "${key}_none"`,
    ).join(', ');
    const [
      [totals],
      stages,
      nextSteps,
      ufs,
      lights,
      references,
      pmtsTypes,
      monthRows,
      statusRows,
      [last],
      [outOfSheet],
      [outOfPanel],
      esteiraRows,
    ] = await Promise.all([
      this.ds.query<Record<string, number>[]>(
        `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE p.kind = 'SN')::int AS sn,
                COUNT(*) FILTER (WHERE p.kind = 'AS')::int AS as,
                COUNT(*) FILTER (WHERE p.changed_at >= (SELECT max(created_at) FROM pmo_imports WHERE deleted_at IS NULL))::int AS recent,
                ${poSql}
           FROM ${f.from} WHERE ${f.where}`,
        f.params,
      ),
      group('p.stage'),
      group('p.next_step'),
      group('p.uf'),
      group('p.light'),
      group('p.reference'),
      group(`p.scope->>'pmtsType'`),
      this.ds.query<{ key: string | null; total: number; sn: number; as: number }[]>(
        `SELECT p.meta_month AS key, COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE p.kind = 'SN')::int AS sn, COUNT(*) FILTER (WHERE p.kind = 'AS')::int AS as
           FROM ${months.from} WHERE ${months.where} GROUP BY 1 ORDER BY 1 NULLS LAST`,
        months.params,
      ),
      q.projectId
        ? this.ds.query<{ key: PmoStatus; total: number }[]>(
            `SELECT ${statuses.status} AS key, COUNT(*)::int AS total
               FROM ${statuses.from} WHERE ${statuses.where} GROUP BY 1`,
            statuses.params,
          )
        : Promise.resolve([]),
      this.imports().then((list) => [list[0] ?? null]),
      this.ds.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM pmo_sites WHERE deleted_at IS NULL AND NOT in_sheet`,
      ),
      this.ds.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM pmo_sites WHERE deleted_at IS NULL AND in_sheet AND in_panel = false`,
      ),
      this.ds.query<EsteiraRow[]>(
        `SELECT p.kind, p.stage, p.rollout_status AS "rolloutStatus", p.wr_sent AS "wrSent",
                p.wr_approved AS "wrApproved", p.ppi_done AS "ppiDone"
           FROM ${f.from} WHERE ${f.where}`,
        f.params,
      ),
    ]);
    const po = Object.fromEntries(
      PO_KEYS.map(([key]) => [
        key,
        { ok: totals[`${key}_ok`], nok: totals[`${key}_nok`], none: totals[`${key}_none`] },
      ]),
    );
    const byStatus = Object.fromEntries(statusRows.map((s) => [s.key, s.total]));
    return {
      lastImport: last,
      totals: {
        total: totals.total,
        sn: totals.sn,
        as: totals.as,
        recent: totals.recent,
        outOfSheet: outOfSheet.n,
        outOfPanel: outOfPanel.n,
      },
      esteira: esteiraOf(esteiraRows),
      status: q.projectId
        ? { NEW: byStatus.NEW ?? 0, UPDATED: byStatus.UPDATED ?? 0, SYNCED: byStatus.SYNCED ?? 0 }
        : null,
      po,
      months: monthRows,
      stages,
      nextSteps,
      ufs,
      lights,
      references,
      pmtsTypes,
    };
  }

  /**
   * The Visão geral: the PMTS of the Painel's cut in the latest sheet, grouped by a column of the
   * sheet (the "Mega projeto" by default), with what is left for us, the Pré-Solução queue (with
   * and without the executive project) per goal month, and how many are already in an active
   * project of Rollup (the same projects the Visão geral shows as cards).
   */
  async overview(q: PmoOverviewQuery) {
    const by = (q.by ?? 'megaProject') as OverviewGroup;
    const [rows, last] = await Promise.all([
      this.ds.query<OverviewRow[]>(
        `SELECT ${OVERVIEW_GROUPS[by]} AS key, p.next_step AS "nextStep",
                p.executive_project AS "executiveProject", p.meta_month AS "metaMonth",
                EXISTS (SELECT 1 FROM sites s
                          JOIN projects pr ON pr.id = s.project_id AND pr.deleted_at IS NULL AND pr.active
                         WHERE s.client_code = p.pmts AND s.deleted_at IS NULL) AS "inRollup",
                COUNT(*)::int AS n
           FROM pmo_sites p
          WHERE p.deleted_at IS NULL AND p.in_sheet AND p.in_panel IS NOT FALSE
          GROUP BY 1, 2, 3, 4, 5`,
      ),
      this.ds.query<{ created_at: Date }[]>(
        `SELECT created_at FROM pmo_imports WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      ),
    ]);
    return { by, importedAt: last[0]?.created_at ?? null, ...overviewOf(rows) };
  }

  private rowsQuery(f: ReturnType<PmoService['filter']>) {
    const linked = f.status === 'NULL::text' ? 'NULL::uuid' : 's.id';
    const snapshot = f.status === 'NULL::text' ? 'NULL::jsonb' : 'l.snapshot';
    const ranks = BOARD_DOC_KEYS.map(
      (doc) => `${f.board ? boardColumn(doc) : 'NULL::int'} AS ${doc}_rank`,
    ).join(', ');
    return `SELECT p.*, ${f.status} AS status, ${linked} AS site_id, ${snapshot} AS snapshot, ${ranks},
                   (SELECT u.name FROM users u WHERE u.id = p.executive_project_by) AS executive_project_by_name,
                   (SELECT u.name FROM users u WHERE u.id = p.work_decision_by) AS work_decision_by_name,
                   (SELECT COUNT(*)::int FROM pmo_site_notes n WHERE n.pmo_site_id = p.id) AS work_notes,
                   (SELECT json_agg(json_build_object('id', pr.id, 'name', pr.name) ORDER BY pr.name)
                      FROM sites s2 JOIN projects pr ON pr.id = s2.project_id AND pr.deleted_at IS NULL
                     WHERE s2.client_code = p.pmts AND s2.deleted_at IS NULL) AS projects
              FROM ${f.from} WHERE ${f.where}`;
  }

  /**
   * The sheet's Painel as it is clicked: the PMTS of the latest import (in the Painel's cut unless
   * "all"; still in the sheet unless inSheet says otherwise), filtered by the slicers, with the esteira and which slicer items still have data.
   * Aggregates only (no PMTS, project or file data): the PMO account reads it too.
   */
  async panel(q: PmoSlicerQuery) {
    const where = ['p.deleted_at IS NULL'];
    const inSheet = q.inSheet ?? 'yes';
    if (inSheet === 'yes') where.push('p.in_sheet');
    else if (inSheet === 'no') where.push('NOT p.in_sheet');
    if ((q.cut ?? 'panel') === 'panel') where.push('p.in_panel IS NOT FALSE');
    const [rows, last] = await Promise.all([
      this.ds.query<PanelRow[]>(
        `SELECT p.kind, p.stage, p.rollout_status AS "rolloutStatus", p.wr_sent AS "wrSent",
                p.wr_approved AS "wrApproved", p.ppi_done AS "ppiDone", p.region, p.uf,
                p.project_year AS "projectYear", p.meta_month AS "metaMonth", p.ovbk,
                p.survey_vendor AS "surveyVendor", p.project_vendor AS "projectVendor",
                p.installer_vendor AS "installerVendor"
           FROM pmo_sites p WHERE ${where.join(' AND ')}`,
      ),
      this.ds.query<{ created_at: Date }[]>(
        `SELECT created_at FROM pmo_imports WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      ),
    ]);
    return {
      importedAt: last[0]?.created_at ?? null,
      ...panelOf(rows, q, q.kind as EsteiraKind | undefined),
    };
  }

  async list(q: PmoFilterQuery) {
    if (q.projectId) await this.projects.ensureExists(q.projectId);
    const { page, pageSize, skip, take } = paginate(q);
    const f = this.filter(q, {}, true);
    // The count does not need the board unless filtering by it (same params: the join adds none).
    const counted = this.filter(q);
    const order = `${SORT_SQL[q.sort ?? 'pmts']} ${q.dir === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, p.pmts ASC`;
    const [rows, count] = await Promise.all([
      this.ds.query<PmoRow[]>(
        `${this.rowsQuery(f)} ORDER BY ${order} LIMIT ${take} OFFSET ${skip}`,
        f.params,
      ),
      this.ds.query<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM ${counted.from} WHERE ${counted.where}`,
        counted.params,
      ),
    ]);
    return { items: rows.map((r) => this.view(r)), total: count[0]?.n ?? 0, page, pageSize };
  }

  /** Every PMTS matching the filters that can be pulled into the project (new or changed). */
  async selectableIds(q: PmoFilterQuery): Promise<string[]> {
    if (!q.projectId) return [];
    await this.projects.ensureExists(q.projectId);
    const f = this.filter(q);
    const rows: { id: string }[] = await this.ds.query(
      `SELECT p.id FROM ${f.from} WHERE ${f.where} AND (${f.status}) <> 'SYNCED' ORDER BY p.pmts LIMIT 5000`,
      f.params,
    );
    return rows.map((r) => r.id);
  }

  private view(r: PmoRow) {
    const data = dataOfRow(r);
    return {
      id: r.id,
      pmts: r.pmts,
      ...data,
      light: r.light,
      daysInStage: r.days_in_stage,
      inPanel: r.in_panel,
      projectYear: r.project_year,
      ovbk: r.ovbk,
      surveyVendor: r.survey_vendor,
      installerVendor: r.installer_vendor,
      inSheet: r.in_sheet,
      changedAt: r.changed_at,
      executiveProject: {
        status: r.executive_project,
        at: r.executive_project_at,
        by: r.executive_project_by_name,
      },
      projects: r.projects ?? [],
      /** "Fazer?" (ours): the decision, who took it and when, and how many history entries. */
      work: {
        decision: r.work_decision,
        at: r.work_decision_at,
        by: r.work_decision_by_name,
        notes: r.work_notes,
      },
      /** Where its WR, PPI and BOQ are on Rollup's board (null: no card). */
      internal: {
        wr: internalOf(r.wr_rank),
        ppi: internalOf(r.ppi_rank),
        boq: internalOf(r.boq_rank),
      },
      status: r.status,
      siteId: r.site_id,
      changes:
        r.status === 'UPDATED'
          ? r.snapshot
            ? changesOf(r.snapshot, data)
            : ['Site já existe no projeto, ainda sem dados do PMO']
          : [],
    };
  }

  /**
   * Marks how we checked the executive project of a PMTS: to check, missing (ask the client) or in
   * hand. Ours, not the sheet's, so it survives new imports. Only while the PMTS waits for our Pré-Solução: before that it is not
   * our turn, after that it is past.
   */
  async setExecutiveProject(id: string, dto: PmoExecutiveProjectDto) {
    const actorId = this.actorId();
    return withTransaction(this.ds, async (manager) => {
      const [updated]: [
        { id: string; executive_project: ExecutiveProject; executive_project_at: Date }[],
        number,
      ] = await manager.query(
        `UPDATE pmo_sites
            SET executive_project = $2, executive_project_at = now(), executive_project_by = $3,
                updated_at = now(), updated_by = $3
          WHERE id = $1 AND deleted_at IS NULL AND next_step = 'SOLUTION'
          RETURNING id, executive_project, executive_project_at`,
        [id, dto.status, actorId],
      );
      if (!updated.length) {
        const found = await manager.query<{ id: string }[]>(
          'SELECT id FROM pmo_sites WHERE id = $1 AND deleted_at IS NULL',
          [id],
        );
        if (!found.length) throw new ResourceNotFoundException('PMTS');
        throw new BusinessException(
          CommonErrorCodes.PMO_NOT_IN_SOLUTION,
          'Só dá para marcar o projeto executivo quando o que falta para nós é fazer a Pré-Solução.',
        );
      }
      await this.audit.record(
        'pmo.executive_project',
        'pmo_site',
        id,
        { status: dto.status },
        manager,
      );
      const by = actorId
        ? await manager.query<{ name: string }[]>('SELECT name FROM users WHERE id = $1', [actorId])
        : [];
      return {
        id,
        executiveProject: {
          status: updated[0].executive_project,
          at: updated[0].executive_project_at,
          by: by[0]?.name ?? null,
        },
      };
    });
  }

  /**
   * Brings the chosen PMTS into the project: new ones become sites, changed ones update their site
   * (name, place, goal, scope; the acronym of an existing site is kept). Ones already up to date are
   * skipped. Goes through the regular site import, so the same rules apply.
   */
  async pull(dto: PmoPullDto) {
    const actorId = this.actorId();
    await this.projects.ensureExists(dto.projectId);
    // The chosen ids decide: none of the list's filters (sheet, panel cut) applies here.
    const f = this.filter({ projectId: dto.projectId, inSheet: 'all', cut: 'all' });
    const rows = await this.ds.query<PmoRow[]>(
      `${this.rowsQuery(f)} AND p.id = ANY($${f.params.length + 1})`,
      [...f.params, dto.ids],
    );
    const toPull = rows.filter((r) => r.status !== 'SYNCED');
    const base = {
      selected: dto.ids.length,
      alreadySynced: rows.length - toPull.length,
      created: 0,
      updated: 0,
      linked: 0,
      solutionDone: 0,
      ppiDone: 0,
      newTargets: [] as string[],
      errors: [] as { pmts: string; messages: string[] }[],
    };
    if (!toPull.length) return base;

    const scopes: { name: string }[] = await this.ds.query(
      `SELECT name FROM scopes WHERE active AND deleted_at IS NULL`,
    );
    const scopeName = new Map(scopes.map((s) => [normalizeKey(s.name), s.name]));
    // A new site whose documents the sheet says are already made gets them as done (made outside
    // Rollup): the Pré-Solução once the WR is past, the PPI once it is validated.
    const steps: { id: string; code: string }[] = await this.ds.query(
      `SELECT DISTINCT ON (dt.code) pd.id, dt.code FROM project_deliverables pd
         JOIN deliverable_types dt ON dt.id = pd.deliverable_type_id
        WHERE pd.project_id = $1 AND pd.deleted_at IS NULL AND dt.code = ANY($2)
        ORDER BY dt.code, pd.position`,
      [dto.projectId, [PRE_SOLUTION_CODE, PPI_CODE]],
    );
    const stepOf = new Map(steps.map((x) => [x.code, x.id]));
    const doneSteps = (r: PmoRow): string[] => {
      if (r.site_id) return [];
      const done: string[] = [];
      const solution = stepOf.get(PRE_SOLUTION_CODE);
      const ppi = stepOf.get(PPI_CODE);
      if (solution && solutionPast(r.next_step, r.stage)) done.push(solution);
      if (ppi && r.next_step === 'DONE') done.push(ppi);
      return done;
    };
    const importRows = toPull.map((r, i) => {
      const data = dataOfRow(r);
      const scope = data.scope.pmtsType
        ? scopeName.get(normalizeKey(data.scope.pmtsType))
        : undefined;
      const row: Record<string, unknown> = {
        line: i + 1,
        clientCode: r.pmts,
        siteCode: r.site_id ? undefined : data.siteCode,
        name: data.name,
        uf: data.uf,
        city: data.city,
        region: data.region,
        towerOwner: data.towerOwner,
        latitude: data.latitude,
        longitude: data.longitude,
        target: data.metaMonth,
        scope,
        scopeDetail: scopeDetail(data.scope),
        tasks: doneSteps(r).map((step) => ({ step, situation: 'Já concluída' })),
      };
      for (const key of Object.keys(row))
        if (row[key] === null || row[key] === undefined) delete row[key];
      return row;
    });
    const result = await this.importer.commit(
      { projectId: dto.projectId, rows: importRows, skipInvalid: true },
      actorId,
    );
    const invalid = new Set(result.errors.map((e) => e.clientCode));
    const pulled = toPull.filter((r) => !invalid.has(r.pmts));

    const linked = await withTransaction(this.ds, async (manager) => {
      const sites: { id: string; client_code: string }[] = await manager.query(
        `SELECT id, client_code FROM sites WHERE project_id = $1 AND deleted_at IS NULL AND client_code = ANY($2)`,
        [dto.projectId, pulled.map((r) => r.pmts)],
      );
      const siteOf = new Map(sites.map((s) => [s.client_code, s.id]));
      const links = pulled
        .filter((r) => siteOf.has(r.pmts))
        .map((r) => ({
          pmo_site_id: r.id,
          site_id: siteOf.get(r.pmts),
          synced_hash: r.data_hash,
          snapshot: dataOfRow(r),
        }));
      if (links.length)
        await manager.query(
          `INSERT INTO pmo_site_links (pmo_site_id, project_id, site_id, synced_hash, synced_at, snapshot,
                                       created_by, updated_by)
           SELECT r.pmo_site_id, $2, r.site_id, r.synced_hash, now(), r.snapshot, $3, $3
             FROM jsonb_to_recordset($1::jsonb) AS r(pmo_site_id uuid, site_id uuid, synced_hash text, snapshot jsonb)
           ON CONFLICT (pmo_site_id, project_id) WHERE deleted_at IS NULL DO UPDATE SET
                site_id = EXCLUDED.site_id, synced_hash = EXCLUDED.synced_hash, synced_at = now(),
                snapshot = EXCLUDED.snapshot, updated_at = now(), updated_by = EXCLUDED.updated_by`,
          [JSON.stringify(links), dto.projectId, actorId],
        );
      await this.audit.record(
        'pmo.pull',
        'project',
        dto.projectId,
        {
          selected: dto.ids.length,
          pulled: links.length,
          created: result.summary.created,
          updated: result.summary.updated,
          skipped: result.errors.length,
        },
        manager,
      );
      return links.length;
    });

    return {
      ...base,
      created: result.summary.created,
      updated: result.summary.updated,
      linked,
      solutionDone: pulled.filter((r) => doneSteps(r).includes(stepOf.get(PRE_SOLUTION_CODE) ?? ''))
        .length,
      ppiDone: pulled.filter((r) => doneSteps(r).includes(stepOf.get(PPI_CODE) ?? '')).length,
      newTargets: result.summary.newTargets,
      errors: result.errors.map((e) => ({
        pmts: e.clientCode ?? `linha ${e.line}`,
        messages: e.errors.map((x) => x.message),
      })),
    };
  }

  /**
   * PMO data of a project site (shown on the site page); `pmo` is null when it did not come from
   * the sheet (wrapped: a bare null would be an empty response body).
   */
  async ofSite(siteId: string) {
    const rows = await this.ds.query<(PmoRow & { synced_at: Date; synced_hash: string })[]>(
      `SELECT p.*, l.synced_at, l.synced_hash, l.snapshot FROM pmo_site_links l
         JOIN pmo_sites p ON p.id = l.pmo_site_id AND p.deleted_at IS NULL
        WHERE l.site_id = $1 AND l.deleted_at IS NULL LIMIT 1`,
      [siteId],
    );
    const r = rows[0];
    if (!r) return { pmo: null };
    const data = dataOfRow(r);
    const pmo = {
      pmts: r.pmts,
      ...data,
      light: r.light,
      daysInStage: r.days_in_stage,
      inSheet: r.in_sheet,
      syncedAt: r.synced_at,
      outdated: r.synced_hash !== r.data_hash,
      changes: r.synced_hash !== r.data_hash ? changesOf(r.snapshot, data) : [],
    };
    return { pmo };
  }
}
