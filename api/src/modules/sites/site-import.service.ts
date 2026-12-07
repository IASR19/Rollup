import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException } from '../../common/exceptions';
import { withTransaction } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { PipelineSyncService } from '../projects/pipeline-sync.service';
import { ProjectsService } from '../projects/projects.service';
import { ImportSitesDto } from './dto/site.dto';
import {
  missingForCreate,
  normalizeKey,
  ParsedSite,
  parseRow,
  RawRow,
  RowError,
} from './site-import.parser';

export type ImportAction = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'INVALID';

export interface ImportRowResult {
  line: number;
  clientCode: string | null;
  siteCode: string | null;
  action: ImportAction;
  changes: string[];
  errors: RowError[];
}

interface ExistingSite {
  id: string;
  client_code: string;
  site_code: string;
  name: string | null;
  uf: string;
  city: string | null;
  region: string | null;
  structure_type: string | null;
  tower_owner: string | null;
  latitude: string | null;
  longitude: string | null;
  scope_id: string | null;
  scope_detail: string | null;
  target_month: string | null;
  demand_received_at: string;
  notes: string | null;
}

/** Field of the parsed row → current value of an existing site (for change detection). */
const COMPARE: { key: keyof ParsedSite; current: (s: ExistingSite) => unknown }[] = [
  { key: 'siteCode', current: (s) => s.site_code },
  { key: 'name', current: (s) => s.name },
  { key: 'uf', current: (s) => s.uf },
  { key: 'city', current: (s) => s.city },
  { key: 'region', current: (s) => s.region },
  { key: 'structureType', current: (s) => s.structure_type },
  { key: 'towerOwner', current: (s) => s.tower_owner },
  { key: 'latitude', current: (s) => (s.latitude === null ? null : Number(s.latitude)) },
  { key: 'longitude', current: (s) => (s.longitude === null ? null : Number(s.longitude)) },
  { key: 'scopeId', current: (s) => s.scope_id },
  { key: 'scopeDetail', current: (s) => s.scope_detail },
  { key: 'targetMonth', current: (s) => s.target_month },
  { key: 'demandReceivedAt', current: (s) => s.demand_received_at },
  { key: 'notes', current: (s) => s.notes },
];

const FIELD_LABEL: Partial<Record<keyof ParsedSite, string>> = {
  siteCode: 'siteCode',
  scopeId: 'scope',
  targetMonth: 'target',
};

interface Analysis {
  rows: ImportRowResult[];
  parsed: Map<
    number,
    { site: ParsedSite; existing: ExistingSite | null; changes: (keyof ParsedSite)[] }
  >;
  newTargets: string[];
}

/**
 * Spreadsheet import: validation (preview) and commit, keyed by project + client code.
 * Re-importing the same sheet updates in place and never duplicates sites.
 */
@Injectable()
export class SiteImportService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly projects: ProjectsService,
    private readonly sync: PipelineSyncService,
    private readonly audit: AuditService,
  ) {}

  async validate(dto: ImportSitesDto) {
    await this.projects.ensureExists(dto.projectId);
    const analysis = await this.analyze(this.ds.manager, dto);
    return this.report(analysis);
  }

  async commit(dto: ImportSitesDto, actorId: string | null) {
    return withTransaction(this.ds, async (manager) => {
      await this.projects.ensureExists(dto.projectId, manager);
      // One import per project at a time: the analysis must not go stale before the write.
      await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `import:${dto.projectId}`,
      ]);
      const analysis = await this.analyze(manager, dto);
      const report = this.report(analysis);
      if (report.summary.invalid > 0 && !dto.skipInvalid)
        throw new BusinessException(
          CommonErrorCodes.IMPORT_INVALID,
          `A planilha tem ${report.summary.invalid} linha(s) com erro. Corrija ou importe só as válidas.`,
          { summary: report.summary },
        );

      // Targets referenced by the sheet and still missing are created in the project.
      if (analysis.newTargets.length)
        await manager.query(
          `INSERT INTO targets (project_id, month, created_by)
           SELECT $1, m, $3 FROM unnest($2::text[]) AS m
           ON CONFLICT (project_id, month) DO NOTHING`,
          [dto.projectId, analysis.newTargets, actorId],
        );
      const targets: { id: string; month: string }[] = await manager.query(
        `SELECT id, month FROM targets WHERE project_id = $1`,
        [dto.projectId],
      );
      const targetId = new Map(targets.map((t) => [t.month, t.id]));

      const creates: Record<string, unknown>[] = [];
      const updates: Record<string, unknown>[] = [];
      for (const { site, existing, changes } of analysis.parsed.values()) {
        if (!existing)
          creates.push(toRecord(site, Object.keys(site) as (keyof ParsedSite)[], targetId));
        else if (changes.length)
          updates.push({ id: existing.id, ...toRecord(site, changes, targetId) });
      }

      let createdIds: string[] = [];
      if (creates.length) {
        const rows: { id: string }[] = await manager.query(
          `INSERT INTO sites (project_id, client_code, site_code, name, uf, city, region, structure_type, tower_owner,
                              latitude, longitude, scope_id, scope_detail, target_id, demand_received_at, notes, created_by)
           SELECT $1, r.client_code, r.site_code, r.name, r.uf, r.city, r.region, r.structure_type::site_structure_type,
                  r.tower_owner, r.latitude, r.longitude, r.scope_id, r.scope_detail, r.target_id,
                  COALESCE(r.demand_received_at, CURRENT_DATE), r.notes, $3
             FROM jsonb_to_recordset($2::jsonb) AS r(client_code text, site_code text, name text, uf text, city text,
                  region text, structure_type text, tower_owner text, latitude numeric, longitude numeric,
                  scope_id uuid, scope_detail text, target_id uuid, demand_received_at date, notes text)
           RETURNING id`,
          [dto.projectId, JSON.stringify(creates), actorId],
        );
        createdIds = rows.map((r) => r.id);
      }

      if (updates.length) {
        // Only the keys present in each record change (empty cells keep the current value).
        await manager.query(
          `UPDATE sites s SET
              site_code = CASE WHEN r ? 'site_code' THEN r->>'site_code' ELSE s.site_code END,
              name = CASE WHEN r ? 'name' THEN r->>'name' ELSE s.name END,
              uf = CASE WHEN r ? 'uf' THEN r->>'uf' ELSE s.uf END,
              city = CASE WHEN r ? 'city' THEN r->>'city' ELSE s.city END,
              region = CASE WHEN r ? 'region' THEN r->>'region' ELSE s.region END,
              structure_type = CASE WHEN r ? 'structure_type' THEN (r->>'structure_type')::site_structure_type ELSE s.structure_type END,
              tower_owner = CASE WHEN r ? 'tower_owner' THEN r->>'tower_owner' ELSE s.tower_owner END,
              latitude = CASE WHEN r ? 'latitude' THEN (r->>'latitude')::numeric ELSE s.latitude END,
              longitude = CASE WHEN r ? 'longitude' THEN (r->>'longitude')::numeric ELSE s.longitude END,
              scope_id = CASE WHEN r ? 'scope_id' THEN (r->>'scope_id')::uuid ELSE s.scope_id END,
              scope_detail = CASE WHEN r ? 'scope_detail' THEN r->>'scope_detail' ELSE s.scope_detail END,
              target_id = CASE WHEN r ? 'target_id' THEN (r->>'target_id')::uuid ELSE s.target_id END,
              demand_received_at = CASE WHEN r ? 'demand_received_at' THEN (r->>'demand_received_at')::date ELSE s.demand_received_at END,
              notes = CASE WHEN r ? 'notes' THEN r->>'notes' ELSE s.notes END,
              updated_at = now(), updated_by = $2
            FROM jsonb_array_elements($1::jsonb) AS r
           WHERE s.id = (r->>'id')::uuid`,
          [JSON.stringify(updates), actorId],
        );
      }

      await this.sync.syncSites(manager, createdIds, actorId);
      const summary = {
        created: creates.length,
        updated: updates.length,
        unchanged: report.summary.unchanged,
        skipped: report.summary.invalid,
        newTargets: analysis.newTargets,
      };
      await this.audit.record('sites.import', 'project', dto.projectId, summary, manager);
      return { summary, errors: report.rows.filter((r) => r.action === 'INVALID') };
    });
  }

  private report(analysis: Analysis) {
    const count = (a: ImportAction) => analysis.rows.filter((r) => r.action === a).length;
    return {
      summary: {
        total: analysis.rows.length,
        create: count('CREATE'),
        update: count('UPDATE'),
        unchanged: count('UNCHANGED'),
        invalid: count('INVALID'),
        newTargets: analysis.newTargets,
      },
      rows: analysis.rows,
    };
  }

  private async analyze(manager: EntityManager, dto: ImportSitesDto): Promise<Analysis> {
    const scopeRows: { id: string; name: string }[] = await manager.query(
      `SELECT id, name FROM scopes WHERE active AND deleted_at IS NULL`,
    );
    const ctx = { scopes: new Map(scopeRows.map((s) => [normalizeKey(s.name), s.id])) };

    const parsedRows = dto.rows.map((raw, i) => {
      const line = Number.isInteger((raw as RawRow).line) ? Number((raw as RawRow).line) : i + 2;
      return { line, ...parseRow(raw, ctx), raw: raw };
    });

    // Duplicated client codes inside the same sheet.
    const seen = new Map<string, number[]>();
    for (const r of parsedRows) {
      const code = r.partial.clientCode;
      if (code) seen.set(code, [...(seen.get(code) ?? []), r.line]);
    }

    const codes = [...seen.keys()];
    const existingRows: ExistingSite[] = codes.length
      ? await manager.query(
          `SELECT s.id, s.client_code, s.site_code, s.name, s.uf, s.city, s.region, s.structure_type, s.tower_owner,
                  s.latitude, s.longitude, s.scope_id, s.scope_detail, t.month AS target_month,
                  to_char(s.demand_received_at, 'YYYY-MM-DD') AS demand_received_at, s.notes
             FROM sites s LEFT JOIN targets t ON t.id = s.target_id
            WHERE s.project_id = $1 AND s.deleted_at IS NULL AND s.client_code = ANY($2)`,
          [dto.projectId, codes],
        )
      : [];
    const existing = new Map(existingRows.map((e) => [e.client_code, e]));
    const knownTargets: { month: string }[] = await manager.query(
      `SELECT month FROM targets WHERE project_id = $1`,
      [dto.projectId],
    );
    const known = new Set(knownTargets.map((t) => t.month));
    const newTargets = new Set<string>();

    const rows: ImportRowResult[] = [];
    const parsed: Analysis['parsed'] = new Map();
    for (const r of parsedRows) {
      const base = {
        line: r.line,
        clientCode:
          r.site?.clientCode ??
          (typeof r.raw.clientCode === 'string' ? r.raw.clientCode.trim() || null : null),
        siteCode: r.site?.siteCode ?? null,
      };
      if (!r.site) {
        // Also point out what a new site would still be missing, so one pass fixes the row.
        const code = r.partial.clientCode;
        const extra =
          code && !existing.has(code)
            ? missingForCreate(r.partial).filter((m) => !r.errors.some((e) => e.field === m.field))
            : [];
        rows.push({ ...base, action: 'INVALID', changes: [], errors: [...r.errors, ...extra] });
        continue;
      }
      const dupLines = seen.get(r.site.clientCode)!;
      if (dupLines.length > 1) {
        rows.push({
          ...base,
          action: 'INVALID',
          changes: [],
          errors: [
            {
              field: 'clientCode',
              message: `Código repetido na planilha (linhas ${dupLines.join(', ')}).`,
            },
          ],
        });
        continue;
      }
      const current = existing.get(r.site.clientCode) ?? null;
      if (!current) {
        const missing = missingForCreate(r.site);
        if (missing.length) {
          rows.push({ ...base, action: 'INVALID', changes: [], errors: missing });
          continue;
        }
      }
      if (r.site.targetMonth && !known.has(r.site.targetMonth)) newTargets.add(r.site.targetMonth);
      const changes = current
        ? COMPARE.filter(
            ({ key, current: get }) => key in r.site! && r.site![key] !== get(current),
          ).map((c) => c.key)
        : [];
      parsed.set(r.line, { site: r.site, existing: current, changes });
      rows.push({
        ...base,
        siteCode: r.site.siteCode ?? current?.site_code ?? null,
        action: !current ? 'CREATE' : changes.length ? 'UPDATE' : 'UNCHANGED',
        changes: changes.map((c) => FIELD_LABEL[c] ?? c),
        errors: [],
      });
    }
    return { rows, parsed, newTargets: [...newTargets].sort() };
  }
}

const COLUMN: Record<keyof ParsedSite, string> = {
  clientCode: 'client_code',
  siteCode: 'site_code',
  name: 'name',
  uf: 'uf',
  city: 'city',
  region: 'region',
  structureType: 'structure_type',
  towerOwner: 'tower_owner',
  latitude: 'latitude',
  longitude: 'longitude',
  scopeId: 'scope_id',
  scopeDetail: 'scope_detail',
  targetMonth: 'target_id',
  demandReceivedAt: 'demand_received_at',
  notes: 'notes',
};

function toRecord(site: ParsedSite, keys: (keyof ParsedSite)[], targetId: Map<string, string>) {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = site[key];
    if (value === undefined) continue;
    out[COLUMN[key]] = key === 'targetMonth' ? targetId.get(value as string) : value;
  }
  return out;
}
