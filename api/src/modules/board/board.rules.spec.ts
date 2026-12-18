import { ClsUser, UserRole } from '../../common/types/cls-user';
import { ActivityState } from '../pipeline/pipeline.rules';
import {
  Audience,
  BASE_STATES,
  BoardColumnRules,
  canPut,
  canTake,
  canView,
  ColumnField,
  isSystemTitle,
  missingRequirement,
  orderedKeys,
  readFields,
  SYSTEM_COLUMNS,
} from './board.rules';

const S = ActivityState;
const nobody: Audience = { roles: [], userIds: [] };
const column = (over: Partial<BoardColumnRules> = {}): BoardColumnRules => ({
  id: 'c1',
  projectId: 'p1',
  title: 'Aguardar para envio',
  baseState: S.APPROVED,
  put: nobody,
  view: nobody,
  take: nobody,
  requires: [],
  fields: [],
  ...over,
});
const person = (id: string, role: UserRole, superAdmin = false) =>
  ({ id, role, superAdmin }) as ClsUser;
const boss = person('boss', UserRole.ADMIN, true);
const admin = person('admin', UserRole.ADMIN);
const pmo = person('pmo', UserRole.PMO);
const executor = person('executor', UserRole.PARTNER);

describe('who uses a created column', () => {
  it('"somente eu": a person by name, and not even another superadmin', () => {
    const c = column({ put: { roles: [], userIds: ['boss'] } });
    expect(canPut(c, boss)).toBe(true);
    expect(canPut(c, person('other', UserRole.ADMIN, true))).toBe(false);
    expect(canPut(c, admin)).toBe(false);
  });

  it('by profile: ADMIN covers superadmins, SUPERADMIN only them', () => {
    const admins = column({ put: { roles: ['ADMIN'], userIds: [] } });
    expect([boss, admin, pmo, executor].map((u) => canPut(admins, u))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    const supers = column({ take: { roles: ['SUPERADMIN'], userIds: [] } });
    expect([boss, admin, pmo, executor].map((u) => canTake(supers, u))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('a superadmin always sees it, and so does whoever puts or takes cards', () => {
    const c = column({
      put: { roles: ['ADMIN'], userIds: [] },
      take: { roles: ['PMO'], userIds: [] },
    });
    expect([boss, admin, pmo, executor].map((u) => canView(c, u))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(canView(column({ view: { roles: ['PARTNER'], userIds: [] } }), executor)).toBe(true);
  });
});

describe('order of the columns', () => {
  const sends = { id: 'c1', baseState: S.APPROVED };
  const later = { id: 'c2', baseState: S.APPROVED };

  it('default: each created column after the step it hangs from', () => {
    const keys = orderedKeys([], [sends, later]);
    const at = keys.indexOf(S.APPROVED);
    expect(keys.slice(at, at + 4)).toEqual([S.APPROVED, 'c1', 'c2', S.SENT_TO_CLIENT]);
    expect(keys).toHaveLength(SYSTEM_COLUMNS.length + 2);
  });

  it('keeps the saved order, drops what no longer exists and places what is new', () => {
    const saved = [S.PENDING, ...SYSTEM_COLUMNS.filter((s) => s !== S.PENDING), 'gone', 'c1'];
    const keys = orderedKeys(saved, [sends, later]);
    expect(keys[0]).toBe(S.PENDING);
    expect(keys).not.toContain('gone');
    expect(keys.at(-1)).toBe('c1');
    expect(keys[keys.indexOf(S.APPROVED) + 1]).toBe('c2');
  });

  it('a system column the saved order does not know goes after the one before it', () => {
    const saved = SYSTEM_COLUMNS.filter((s) => s !== S.PENDING);
    expect(orderedKeys(saved, [])).toEqual(SYSTEM_COLUMNS);
  });

  it('Pendência is never the step of a created column, and system titles are taken', () => {
    expect(BASE_STATES).not.toContain(S.PENDING);
    expect(isSystemTitle(' pendencia ')).toBe(true);
    expect(isSystemTitle('Aguardar para envio')).toBe(false);
  });
});

describe('what a column asks for', () => {
  it('names everything the task lacks', () => {
    const c = column({ requires: ['EXECUTOR', 'DUE_DATE'] });
    const task = { hasExecutor: false, hasSubmission: false, hasDueDate: false };
    expect(missingRequirement(c, task)).toBe(
      'Para ir para "Aguardar para envio", a tarefa precisa ter um executor e a tarefa precisa ter um prazo.',
    );
    expect(missingRequirement(c, { ...task, hasExecutor: true, hasDueDate: true })).toBeNull();
  });

  const field = (over: Partial<ColumnField>): ColumnField => ({
    id: 'f',
    label: 'Campo',
    type: 'TEXT',
    required: true,
    options: [],
    ...over,
  });

  it('requires, validates and labels each kind of field', () => {
    expect(readFields([field({})], { f: '  ' })).toEqual({
      ok: false,
      message: 'Preencha: Campo.',
    });
    expect(readFields([field({ required: false })], {})).toEqual({ ok: true, filled: [] });
    expect(readFields([field({ type: 'DATE' })], { f: '2026-02-30' }).ok).toBe(false);
    expect(readFields([field({ type: 'DATE' })], { f: '2026-02-28' }).ok).toBe(true);
    const choice = field({ type: 'CHOICE', options: ['E-mail', 'Portal'] });
    expect(readFields([choice], { f: 'Fax' }).ok).toBe(false);
    expect(readFields([choice], { f: 'Portal' })).toEqual({
      ok: true,
      filled: [{ label: 'Campo', type: 'CHOICE', value: 'Portal' }],
    });
    expect(readFields([field({ type: 'CHECK' })], { f: 'true' }).ok).toBe(false);
    expect(readFields([field({ type: 'CHECK' })], { f: true }).ok).toBe(true);
  });
});
