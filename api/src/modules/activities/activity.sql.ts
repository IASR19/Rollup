/** SQL fragments shared by every query that reasons about deadlines (one definition of "atrasado"). */

export const STARTED_STATES_SQL = `('IN_PROGRESS','PENDING','DELIVERED','IN_REVIEW','APPROVED','SENT_TO_CLIENT','CLIENT_APPROVED')`;
/** Work done from our side (deadline met): internally approved or later. */
export const DONE_STATES_SQL = `('APPROVED','SENT_TO_CLIENT','CLIENT_APPROVED')`;
/** Nothing left to do: done, done before Rollup, or not part of this site's flow. */
export const CLOSED_STATES_SQL = `('APPROVED','SENT_TO_CLIENT','CLIENT_APPROVED','PRE_COMPLETED','NOT_APPLICABLE')`;

/** Not delivered yet: the executor and the forecast can still change. */
export const OPEN_STATES_SQL = `('BLOCKED','ON_HOLD','TODO','IN_PROGRESS','PENDING')`;

/**
 * `src` is a step before `own` on the same site (aliases of `activities`): what decides which files
 * a task receives from the others — in its list, on download and in the AI pre-review.
 */
export const isEarlierStepSql = (src: string, own: string) =>
  `(${src}.site_id = ${own}.site_id AND ${src}.deleted_at IS NULL
    AND (SELECT pd.position FROM project_deliverables pd WHERE pd.id = ${src}.project_deliverable_id)
      < (SELECT pd.position FROM project_deliverables pd WHERE pd.id = ${own}.project_deliverable_id))`;

/**
 * Position of the step a pipeline step waits behind (alias of `project_deliverables`): its own,
 * or, when it runs in parallel with the previous one, that of the first step of its parallel group.
 * The step it waits for is the last one of the site, in the flow (not "não se aplica"), before it.
 * -1 when the whole group starts the pipeline (nothing to wait for).
 */
export const waitAnchorSql = (pd: string) =>
  `(SELECT COALESCE(MAX(wx.position), -1) FROM project_deliverables wx
     WHERE wx.project_id = ${pd}.project_id AND wx.deleted_at IS NULL
       AND wx.position <= ${pd}.position AND NOT wx.parallel_with_previous)`;

/**
 * The step `a` (alias of `activities`, its pipeline step aliased `pd`) waits for: the site's last
 * step in the flow before its wait anchor. A LATERAL subquery returning `id`, `state` (text) and
 * `name`; no row for a step that waits for nothing.
 */
export const predecessorLateralSql = (a: string, pd: string) =>
  `SELECT wa.id, wa.state::text AS state, wdt.name FROM activities wa
     JOIN project_deliverables wpd ON wpd.id = wa.project_deliverable_id
     JOIN deliverable_types wdt ON wdt.id = wa.deliverable_type_id
    WHERE wa.site_id = ${a}.site_id AND wa.deleted_at IS NULL AND wa.state <> 'NOT_APPLICABLE'
      AND wpd.position < ${waitAnchorSql(pd)}
    ORDER BY wpd.position DESC LIMIT 1`;

/** Effective due date of an activity: replanned → planned → SLA. */
export const dueDateSql = (a = 'a') =>
  `COALESCE(${a}.replanned_date, ${a}.planned_date, ${a}.sla_due_date)`;

/**
 * Overdue: delivery released (not waiting for the previous step), not closed and the due date is
 * before `todayParam` (a $n placeholder holding YYYY-MM-DD). A step set aside (On hold) or stopped
 * by a pendency is never late, and neither is one still waiting — even if started early: the delay shows on the one it waits for.
 */
export const overdueSql = (todayParam: string, a = 'a') =>
  `(${a}.state NOT IN ${CLOSED_STATES_SQL} AND ${a}.state NOT IN ('BLOCKED','ON_HOLD','PENDING') AND ${a}.delivery_released_at IS NOT NULL AND ${dueDateSql(a)} < ${todayParam}::date)`;

/**
 * The date `n` business days after `start` (weekends and the holidays table skipped).
 * Both arguments are SQL expressions. The 3n+40 day window is always enough for n business days.
 */
export const addBusinessDaysSql = (start: string, n: string) => `(
  SELECT d::date FROM generate_series((${start}) + 1, (${start}) + (3 * (${n}) + 40), interval '1 day') AS g(d)
   WHERE extract(isodow FROM d) < 6 AND NOT EXISTS (SELECT 1 FROM holidays h WHERE h.date = d::date)
   ORDER BY d OFFSET GREATEST((${n}) - 1, 0) LIMIT 1)`;

/** Business days after `from` up to `to` (same day = 0). Both are SQL date expressions. */
export const businessDaysBetweenSql = (from: string, to: string) => `(
  SELECT COUNT(*)::int FROM generate_series((${from}) + 1, (${to}), interval '1 day') AS g(d)
   WHERE extract(isodow FROM d) < 6 AND NOT EXISTS (SELECT 1 FROM holidays h WHERE h.date = d::date))`;

/** A deadline pushed `n` business days ahead (0 = as it is; no date stays without one). */
export const pushDateSql = (date: string, n: string) =>
  `(CASE WHEN (${n}) > 0 THEN ${addBusinessDaysSql(date, n)} ELSE (${date}) END)`;

/** The São Paulo calendar date of an instant column. */
export const localDateSql = (instant: string) =>
  `(${instant} AT TIME ZONE 'America/Sao_Paulo')::date`;
