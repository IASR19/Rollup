import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { BusinessException } from '../../common/exceptions';
import { withTransaction } from '../../shared/helpers/transaction';
import { ActivityPlanningService } from '../activities/activity-planning.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService, Outbox } from '../notifications/notifications.service';
import { FLOW_EDITABLE_STATES, FlowStatus } from '../pipeline/pipeline.rules';
import { PipelineSyncService } from '../projects/pipeline-sync.service';
import { ProjectsService } from '../projects/projects.service';
import { ImportSitesDto } from './dto/site.dto';
import {
  cellText,
  missingForCreate,
  normalizeKey,
  parseDate,
  ParsedSite,
  parseRow,
  parseSituation,
  RawRow,
  RawTask,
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

/** What the sheet changes in one task of the row (only what differs from today). */
interface TaskOp {
  stepId: string;
  partnerId?: string;
  flow?: FlowStatus;
  plannedDate?: string;
}

interface CurrentTask {
  site_id: string;
  project_deliverable_id: string;
  partner_id: string | null;
  state: string;
  delivered: boolean;
  planned_date: string | null;
}

/** Pipeline steps and executors, to read the task columns of the sheet. */
interface TaskContext {
  steps: Map<string, string>;
  executorsByName: Map<string, { id: string; active: boolean }[]>;
  executorsByEmail: Map<string, { id: string; active: boolean }>;
  current: Map<string, CurrentTask>;
}

interface Analysis {
  rows: ImportRowResult[];
  parsed: Map<
    number,
    {
      site: ParsedSite;
      existing: ExistingSite | null;
      changes: (keyof ParsedSite)[];
      tasks: TaskOp[];
    }
  >;
  newTargets: string[];
}

const ASSIGNABLE = ['BLOCKED', 'TODO', 'IN_PROGRESS'];
const MAX_TASKS_PER_ROW = 50;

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
    private readonly planning: ActivityPlanningService,
    private readonly notifications: NotificationsService,
  ) {}

  async validate(dto: ImportSitesDto) {
    await this.projects.ensureExists(dto.projectId);
    const analysis = await this.analyze(this.ds.manager, dto);
    return this.report(analysis);
  }

  async commit(dto: ImportSitesDto, actorId: string | null) {
    const outbox: Outbox = [];
    const result = await withTransaction(this.ds, async (manager) => {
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
      const siteIdByCode = new Map<string, string>();
      for (const { existing } of analysis.parsed.values())
        if (existing) siteIdByCode.set(existing.client_code, existing.id);
      if (creates.length) {
        const rows: { id: string; client_code: string }[] = await manager.query(
          `INSERT INTO sites (project_id, client_code, site_code, name, uf, city, region, structure_type, tower_owner,
                              latitude, longitude, scope_id, scope_detail, target_id, demand_received_at, notes, created_by)
           SELECT $1, r.client_code, r.site_code, r.name, r.uf, r.city, r.region, r.structure_type::site_structure_type,
                  r.tower_owner, r.latitude, r.longitude, r.scope_id, r.scope_detail, r.target_id,
                  COALESCE(r.demand_received_at, CURRENT_DATE), r.notes, $3
             FROM jsonb_to_recordset($2::jsonb) AS r(client_code text, site_code text, name text, uf text, city text,
                  region text, structure_type text, tower_owner text, latitude numeric, longitude numeric,
                  scope_id uuid, scope_detail text, target_id uuid, demand_received_at date, notes text)
           RETURNING id, client_code`,
          [dto.projectId, JSON.stringify(creates), actorId],
        );
        createdIds = rows.map((r) => r.id);
        for (const r of rows) siteIdByCode.set(r.client_code, r.id);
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
      const tasks = await this.applyTasks(manager, analysis, siteIdByCode, actorId, outbox);
      const summary = {
        created: creates.length,
        updated: updates.length,
        tasks,
        unchanged: report.summary.unchanged,
        skipped: report.summary.invalid,
        newTargets: analysis.newTargets,
      };
      await this.audit.record('sites.import', 'project', dto.projectId, summary, manager);
      return { summary, errors: report.rows.filter((r) => r.action === 'INVALID') };
    });
    await this.notifications.flush(outbox);
    return result;
  }

  /**
   * Task columns of the sheet, after the sites exist: situation in the flow first (it decides
   * whether a step takes an executor), then executor, then planned date. Set-based, grouped.
   */
  private async applyTasks(
    manager: EntityManager,
    analysis: Analysis,
    siteIdByCode: Map<string, string>,
    actorId: string | null,
    outbox: Outbox,
  ) {
    const entries = [...analysis.parsed.values()].filter((e) => e.tasks.length);
    if (!entries.length) return 0;
    const siteIds = entries.map((e) => siteIdByCode.get(e.site.clientCode)!).filter(Boolean);
    const acts: { id: string; site_id: string; project_deliverable_id: string }[] =
      await manager.query(
        `SELECT id, site_id, project_deliverable_id FROM activities
          WHERE site_id = ANY($1) AND deleted_at IS NULL`,
        [siteIds],
      );
    const activityOf = new Map(acts.map((a) => [`${a.site_id}:${a.project_deliverable_id}`, a.id]));
    const flows = new Map<FlowStatus, string[]>();
    const assignments = new Map<string, string[]>();
    const dates = new Map<string, string[]>();
    const touched = new Set<string>();
    const push = <K>(map: Map<K, string[]>, key: K, value: string) =>
      map.set(key, [...(map.get(key) ?? []), value]);
    for (const e of entries) {
      const siteId = siteIdByCode.get(e.site.clientCode);
      if (!siteId) continue;
      for (const op of e.tasks) {
        const id = activityOf.get(`${siteId}:${op.stepId}`);
        if (!id) continue;
        touched.add(id);
        if (op.flow) push(flows, op.flow, id);
        if (op.partnerId) push(assignments, op.partnerId, id);
        if (op.plannedDate) push(dates, `${op.stepId}|${op.plannedDate}`, siteId);
      }
    }
    for (const [status, ids] of flows) await this.planning.applyFlow(manager, ids, status, actorId);
    for (const [partnerId, ids] of assignments)
      await this.planning.assignPartner(manager, { activityIds: ids }, partnerId, actorId, outbox);
    for (const [key, ids] of dates) {
      const [stepId, plannedDate] = key.split('|');
      await this.planning.setDates(
        manager,
        { siteIds: ids, projectDeliverableId: stepId },
        { plannedDate },
        actorId,
      );
    }
    return touched.size;
  }

  private async taskContext(
    manager: EntityManager,
    projectId: string,
    siteIds: string[],
  ): Promise<TaskContext> {
    const steps: { id: string; name: string }[] = await manager.query(
      `SELECT pd.id, dt.name FROM project_deliverables pd
         JOIN deliverable_types dt ON dt.id = pd.deliverable_type_id
        WHERE pd.project_id = $1`,
      [projectId],
    );
    const executors: { id: string; name: string; active: boolean; email: string | null }[] =
      await manager.query(
        `SELECT p.id, p.name, p.active, u.email FROM partners p
           LEFT JOIN users u ON u.partner_id = p.id AND u.deleted_at IS NULL
          WHERE p.deleted_at IS NULL`,
      );
    const byName = new Map<string, { id: string; active: boolean }[]>();
    for (const x of executors) {
      const key = normalizeKey(x.name);
      byName.set(key, [...(byName.get(key) ?? []), { id: x.id, active: x.active }]);
    }
    const current: CurrentTask[] = siteIds.length
      ? await manager.query(
          `SELECT site_id, project_deliverable_id, partner_id, state::text AS state,
                  first_delivered_at IS NOT NULL AS delivered,
                  to_char(planned_date, 'YYYY-MM-DD') AS planned_date
             FROM activities WHERE site_id = ANY($1) AND deleted_at IS NULL`,
          [siteIds],
        )
      : [];
    return {
      steps: new Map(steps.map((x) => [x.id, x.name])),
      executorsByName: byName,
      executorsByEmail: new Map(
        executors
          .filter((x) => x.email)
          .map((x) => [x.email!.toLowerCase(), { id: x.id, active: x.active }]),
      ),
      current: new Map(current.map((c) => [`${c.site_id}:${c.project_deliverable_id}`, c])),
    };
  }

  /** Reads the task cells of one row against the current tasks of the site (if it exists). */
  private readTasks(raw: unknown, siteId: string | null, ctx: TaskContext) {
    const ops: TaskOp[] = [];
    const errors: RowError[] = [];
    const changes: string[] = [];
    if (raw === undefined || raw === null) return { ops, errors, changes };
    if (!Array.isArray(raw) || raw.length > MAX_TASKS_PER_ROW) {
      errors.push({ field: 'tasks', message: 'Colunas de tarefas em formato inválido.' });
      return { ops, errors, changes };
    }
    for (const cell of raw as RawTask[]) {
      const stepId = typeof cell?.step === 'string' ? cell.step : '';
      const step = ctx.steps.get(stepId);
      if (!step) {
        errors.push({
          field: 'tasks',
          message: 'Etapa que não existe mais no pipeline do projeto.',
        });
        continue;
      }
      const fail = (message: string) =>
        errors.push({ field: 'tasks', message: `${step}: ${message}` });
      const current = siteId ? ctx.current.get(`${siteId}:${stepId}`) : undefined;
      const currentFlow: FlowStatus =
        current?.state === 'PRE_COMPLETED' || current?.state === 'NOT_APPLICABLE'
          ? current.state
          : 'ACTIVE';
      const op: TaskOp = { stepId };

      const situationText = cellText(cell.situation);
      let flow = currentFlow;
      if (situationText) {
        const parsed = parseSituation(situationText);
        if (!parsed)
          fail(`situação "${situationText}" inválida. Use Ativa, Já concluída ou Não se aplica.`);
        else if (parsed !== currentFlow) {
          const editable =
            !current ||
            (!current.delivered && (FLOW_EDITABLE_STATES as string[]).includes(current.state));
          if (!editable) fail('esta etapa já teve entrega; a situação no fluxo não muda mais.');
          else {
            op.flow = parsed;
            flow = parsed;
            changes.push(`${step}: situação`);
          }
        }
      }

      const executorText = cellText(cell.executor);
      if (executorText) {
        const found = executorText.includes('@')
          ? [ctx.executorsByEmail.get(executorText.toLowerCase())].filter(
              (x): x is { id: string; active: boolean } => Boolean(x),
            )
          : (ctx.executorsByName.get(normalizeKey(executorText)) ?? []);
        if (!found.length)
          fail(`executor "${executorText}" não encontrado. Use o nome ou o e-mail cadastrado.`);
        else if (found.length > 1)
          fail(`há mais de um executor chamado "${executorText}". Use o e-mail.`);
        else if (!found[0].active) fail(`o executor "${executorText}" está inativo.`);
        else if (found[0].id !== (current?.partner_id ?? null)) {
          const stateAfter = flow === 'ACTIVE' ? (current?.state ?? 'BLOCKED') : flow;
          if (flow !== 'ACTIVE')
            fail('etapa fora do fluxo (já concluída ou não se aplica) não recebe executor.');
          else if (!ASSIGNABLE.includes(stateAfter) && !(current && currentFlow !== 'ACTIVE'))
            fail('esta etapa já teve entrega; o executor não muda mais.');
          else {
            op.partnerId = found[0].id;
            changes.push(`${step}: executor`);
          }
        }
      }

      const dateText = cellText(cell.plannedDate);
      if (dateText) {
        const date = parseDate(dateText);
        if (!date) fail(`data planejada "${dateText}" inválida. Use DD/MM/AAAA.`);
        else if (date !== (current?.planned_date ?? null)) {
          op.plannedDate = date;
          changes.push(`${step}: data planejada`);
        }
      }
      if (op.flow || op.partnerId || op.plannedDate) ops.push(op);
    }
    return { ops, errors, changes };
  }

  private report(analysis: Analysis) {
    const count = (a: ImportAction) => analysis.rows.filter((r) => r.action === a).length;
    let tasks = 0;
    for (const p of analysis.parsed.values()) tasks += p.tasks.length;
    return {
      summary: {
        total: analysis.rows.length,
        tasks,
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
    const taskCtx = await this.taskContext(
      manager,
      dto.projectId,
      existingRows.map((e) => e.id),
    );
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
      const tasks = this.readTasks(
        (r.raw as { tasks?: unknown }).tasks,
        current?.id ?? null,
        taskCtx,
      );
      if (tasks.errors.length) {
        rows.push({ ...base, action: 'INVALID', changes: [], errors: tasks.errors });
        continue;
      }
      if (r.site.targetMonth && !known.has(r.site.targetMonth)) newTargets.add(r.site.targetMonth);
      const changes = current
        ? COMPARE.filter(
            ({ key, current: get }) => key in r.site! && r.site![key] !== get(current),
          ).map((c) => c.key)
        : [];
      parsed.set(r.line, { site: r.site, existing: current, changes, tasks: tasks.ops });
      rows.push({
        ...base,
        siteCode: r.site.siteCode ?? current?.site_code ?? null,
        action: !current ? 'CREATE' : changes.length || tasks.ops.length ? 'UPDATE' : 'UNCHANGED',
        changes: [...changes.map((c) => FIELD_LABEL[c] ?? c), ...(current ? tasks.changes : [])],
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
