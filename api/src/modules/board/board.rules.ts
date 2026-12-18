import { ClsUser, UserRole } from '../../common/types/cls-user';
import { ActivityState, BOARD_LABEL } from '../pipeline/pipeline.rules';

/**
 * Rules of a project's board. Pure functions (no database).
 *
 * A column created by the superadmin hangs from one step of the flow (`baseState`): a card there is
 * still in that state for deadlines, payments and reports, only shown apart. The system columns
 * (one per state) never change; only the order in which a project shows them does.
 */

/** Profiles a column's rules name. ADMIN is every admin, superadmins included. */
export const BOARD_ROLES = ['SUPERADMIN', 'ADMIN', 'PMO', 'PARTNER'] as const;
export type BoardRole = (typeof BOARD_ROLES)[number];

/** Who a rule covers: whole profiles and, if wanted, people by name. */
export interface Audience {
  roles: BoardRole[];
  userIds: string[];
}

export const COLUMN_REQUIREMENTS = ['EXECUTOR', 'SUBMISSION', 'DUE_DATE'] as const;
export type ColumnRequirement = (typeof COLUMN_REQUIREMENTS)[number];

const REQUIREMENT_MESSAGE: Record<ColumnRequirement, string> = {
  EXECUTOR: 'a tarefa precisa ter um executor',
  SUBMISSION: 'a tarefa precisa ter o arquivo da revisão atual',
  DUE_DATE: 'a tarefa precisa ter um prazo',
};

export const FIELD_TYPES = ['TEXT', 'DATE', 'CHOICE', 'CHECK'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Something to fill in when a card enters the column. */
export interface ColumnField {
  id: string;
  label: string;
  type: FieldType;
  required: boolean;
  /** CHOICE only. */
  options: string[];
}

export interface BoardColumnRules {
  id: string;
  projectId: string;
  title: string;
  baseState: ActivityState;
  /** Who puts a card in it. */
  put: Audience;
  /** Who sees it (the others see its cards in the column of `baseState`). */
  view: Audience;
  /** Who takes a card out of it, moving the task forward included. */
  take: Audience;
  requires: ColumnRequirement[];
  fields: ColumnField[];
}

/** The system columns, in their default order (steps outside the flow are not on the board). */
export const SYSTEM_COLUMNS: ActivityState[] = [
  ActivityState.BLOCKED,
  ActivityState.ON_HOLD,
  ActivityState.TODO,
  ActivityState.IN_PROGRESS,
  ActivityState.PENDING,
  ActivityState.DELIVERED,
  ActivityState.IN_REVIEW,
  ActivityState.APPROVED,
  ActivityState.SENT_TO_CLIENT,
  ActivityState.CLIENT_APPROVED,
];

/** Steps a created column may hang from: Pendência has its own rules. */
export const BASE_STATES = SYSTEM_COLUMNS.filter((s) => s !== ActivityState.PENDING);

type Viewer = Pick<ClsUser, 'id' | 'role' | 'superAdmin'>;

export function inAudience(a: Audience, user: Viewer): boolean {
  if (a.userIds.includes(user.id)) return true;
  return a.roles.some((r) =>
    r === 'SUPERADMIN'
      ? user.role === UserRole.ADMIN && user.superAdmin === true
      : r === (user.role as string),
  );
}

export const canPut = (c: BoardColumnRules, user: Viewer) => inAudience(c.put, user);
export const canTake = (c: BoardColumnRules, user: Viewer) => inAudience(c.take, user);

/** A superadmin always sees it (to configure it); whoever puts or takes cards sees it too. */
export const canView = (c: BoardColumnRules, user: Viewer) =>
  (user.role === UserRole.ADMIN && user.superAdmin === true) ||
  inAudience(c.view, user) ||
  canPut(c, user) ||
  canTake(c, user);

/**
 * The columns in the order the project saved. A column the saved order does not know yet goes next
 * to where it belongs: a created one after the step it hangs from, a system one after the previous.
 */
export function orderedKeys(
  saved: string[],
  custom: Pick<BoardColumnRules, 'id' | 'baseState'>[],
): string[] {
  const known = new Set<string>([...SYSTEM_COLUMNS, ...custom.map((c) => c.id)]);
  const out = [...new Set(saved)].filter((k) => known.has(k));
  SYSTEM_COLUMNS.forEach((state, i) => {
    if (out.includes(state)) return;
    const at = i === 0 ? 0 : out.indexOf(SYSTEM_COLUMNS[i - 1]) + 1;
    out.splice(at, 0, state);
  });
  const baseOf = new Map(custom.map((c) => [c.id, c.baseState as string]));
  for (const c of custom) {
    if (out.includes(c.id)) continue;
    let at = out.indexOf(c.baseState) + 1;
    while (at < out.length && baseOf.get(out[at]) === c.baseState) at++;
    out.splice(at, 0, c.id);
  }
  return out;
}

/** Same title as another column of the project (accents and case aside)? */
export const foldTitle = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

export const isSystemTitle = (title: string) =>
  SYSTEM_COLUMNS.some((s) => foldTitle(BOARD_LABEL[s]) === foldTitle(title));

/** What the task still lacks to enter the column; null = nothing. */
export function missingRequirement(
  c: Pick<BoardColumnRules, 'title' | 'requires'>,
  task: { hasExecutor: boolean; hasSubmission: boolean; hasDueDate: boolean },
): string | null {
  const ok: Record<ColumnRequirement, boolean> = {
    EXECUTOR: task.hasExecutor,
    SUBMISSION: task.hasSubmission,
    DUE_DATE: task.hasDueDate,
  };
  const missing = c.requires.filter((r) => !ok[r]).map((r) => REQUIREMENT_MESSAGE[r]);
  return missing.length ? `Para ir para "${c.title}", ${missing.join(' e ')}.` : null;
}

const MAX_TEXT = 1000;

function isDay(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export interface FilledField {
  label: string;
  type: FieldType;
  value: string | boolean;
}

/** Checks what was filled in and keeps it with the labels of the day (history survives edits). */
export function readFields(
  fields: ColumnField[],
  values: Record<string, unknown>,
): { ok: true; filled: FilledField[] } | { ok: false; message: string } {
  const filled: FilledField[] = [];
  for (const f of fields) {
    const raw = values[f.id];
    if (f.type === 'CHECK') {
      if (f.required && raw !== true) return { ok: false, message: `Confirme: ${f.label}.` };
      filled.push({ label: f.label, type: f.type, value: raw === true });
      continue;
    }
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      if (f.required) return { ok: false, message: `Preencha: ${f.label}.` };
      continue;
    }
    if (value.length > MAX_TEXT)
      return { ok: false, message: `${f.label}: no máximo ${MAX_TEXT} caracteres.` };
    if (f.type === 'DATE' && !isDay(value))
      return { ok: false, message: `${f.label}: data inválida.` };
    if (f.type === 'CHOICE' && !f.options.includes(value))
      return { ok: false, message: `${f.label}: escolha uma das opções.` };
    filled.push({ label: f.label, type: f.type, value });
  }
  return { ok: true, filled };
}
