/** SQL fragments shared by every query that reasons about deadlines (one definition of "atrasado"). */

export const STARTED_STATES_SQL = `('IN_PROGRESS','DELIVERED','IN_REVIEW','APPROVED','SENT_TO_CLIENT','CLIENT_APPROVED')`;
/** Work done from our side (deadline met): internally approved or later. */
export const DONE_STATES_SQL = `('APPROVED','SENT_TO_CLIENT','CLIENT_APPROVED')`;

/** Effective due date of an activity: replanned → planned → SLA. */
export const dueDateSql = (a = 'a') =>
  `COALESCE(${a}.replanned_date, ${a}.planned_date, ${a}.sla_due_date)`;

/**
 * Overdue: workable (not blocked), not done and the due date is before `todayParam` (a $n placeholder
 * holding YYYY-MM-DD). A blocked activity is never late itself: the delay shows on the one blocking it.
 */
export const overdueSql = (todayParam: string, a = 'a') =>
  `(${a}.state NOT IN ${DONE_STATES_SQL} AND ${a}.state <> 'BLOCKED' AND ${dueDateSql(a)} < ${todayParam}::date)`;

/**
 * The date `n` business days after `start` (weekends and the holidays table skipped).
 * Both arguments are SQL expressions. The 3n+40 day window is always enough for n business days.
 */
export const addBusinessDaysSql = (start: string, n: string) => `(
  SELECT d::date FROM generate_series((${start}) + 1, (${start}) + (3 * (${n}) + 40), interval '1 day') AS g(d)
   WHERE extract(isodow FROM d) < 6 AND NOT EXISTS (SELECT 1 FROM holidays h WHERE h.date = d::date)
   ORDER BY d OFFSET GREATEST((${n}) - 1, 0) LIMIT 1)`;
