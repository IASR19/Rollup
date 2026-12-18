import { randomUUID } from 'crypto';

import { UserRole } from '../src/common/types/cls-user';
import { MailService } from '../src/modules/mail/mail.service';
import { addBusinessDays, todaySaoPaulo } from '../src/shared/helpers/business-days';
import {
  createPartner,
  createProject,
  http,
  Session,
  setupApp,
  teardown,
  TestContext,
  userSession,
} from './helpers';

interface Card {
  id: string;
  state: string;
  actions: string[];
  moves: string[];
  dueDate: string | null;
  plannedDate: string | null;
  overdue: boolean;
  column: { id: string; title: string } | null;
  columnLocked: boolean;
  columnTargets: string[];
  pendency: { title: string; returnsTo: string; dueDateIfSolvedToday: string | null } | null;
  canOpenPendency: boolean;
  canResolvePendency: boolean;
  deliverable: { name: string };
}

const nobody = { roles: [] as string[], userIds: [] as string[] };
const admins = { roles: ['ADMIN'], userIds: [] as string[] };

describe('Board: created columns and Pendência (e2e)', () => {
  let ctx: TestContext;
  let line = 0;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  const boss = () => http(ctx.app, ctx.admin);

  /** One site with the package ready and an executor on its first step (A fazer). */
  async function scenario(overrides: Record<string, unknown> = {}) {
    const project = await createProject(ctx, overrides);
    const code = `BC${++line}`;
    await boss()
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [{ line: 2, clientCode: code, siteCode: code, uf: 'SP' }],
      });
    const siteIds = (await boss().get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    await boss()
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds, action: 'PACKAGE_READY' })
      .expect(200);
    const partner = await createPartner(ctx);
    const executor = await userSession(ctx, UserRole.PARTNER, partner.id);
    const first = async (session: Session = ctx.admin) =>
      (
        (await http(ctx.app, session).get(`/activities?projectId=${project.id}`).expect(200)).body
          .items as Card[]
      ).find((c) => c.deliverable.name === project.pipeline[0].name)!;
    const card = await first();
    await boss()
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [card.id], partnerId: partner.id })
      .expect(200);
    return { project, id: card.id, siteId: siteIds[0], partner, executor, first };
  }

  const columnDto = (over: Record<string, unknown> = {}) => ({
    title: 'Aguardar para envio',
    baseState: 'APPROVED',
    put: admins,
    view: admins,
    take: admins,
    requires: [],
    fields: [],
    ...over,
  });

  async function createColumn(projectId: string, over: Record<string, unknown> = {}) {
    const res = await boss()
      .post(`/projects/${projectId}/board/columns`)
      .send(columnDto(over))
      .expect(201);
    const title = (over.title as string) ?? 'Aguardar para envio';
    return (res.body.columns as { id: string; title: string }[]).find((c) => c.title === title)!.id;
  }

  const move = (id: string, body: Record<string, unknown>, session: Session = ctx.admin) =>
    http(ctx.app, session).post(`/activities/${id}/move`).send(body);
  const setColumn = (id: string, body: Record<string, unknown>, session: Session = ctx.admin) =>
    http(ctx.app, session).put(`/activities/${id}/column`).send(body);

  it('only the superadmin configures; titles do not repeat; the order is per project', async () => {
    const { project } = await scenario();
    const other = await createProject(ctx);
    const admin = await userSession(ctx, UserRole.ADMIN);
    const url = `/projects/${project.id}/board`;
    for (const session of [admin.session, (await userSession(ctx, UserRole.PMO)).session]) {
      await http(ctx.app, session).get(`${url}/config`).expect(403);
      await http(ctx.app, session).post(`${url}/columns`).send(columnDto()).expect(403);
      await http(ctx.app, session).put(`${url}/order`).send({ keys: [] }).expect(403);
      expect((await http(ctx.app, session).get(url).expect(200)).body.canConfigure).toBe(false);
    }

    const id = await createColumn(project.id);
    await boss()
      .post(`${url}/columns`)
      .send(columnDto({ title: 'aguardar  PARA envio' }))
      .expect(409);
    await boss()
      .post(`${url}/columns`)
      .send(columnDto({ title: 'Pendencia' }))
      .expect(409);
    await boss()
      .post(`${url}/columns`)
      .send(columnDto({ title: 'Outra', baseState: 'PENDING' }))
      .expect(400);

    const keysOf = async (projectId: string) =>
      ((await boss().get(`/projects/${projectId}/board`)).body.columns as { key: string }[]).map(
        (c) => c.key,
      );
    const keys = await keysOf(project.id);
    expect(keys[keys.indexOf('APPROVED') + 1]).toBe(id);
    expect(keys).toContain('PENDING');

    const reordered = [id, 'PENDING', ...keys.filter((k) => k !== id && k !== 'PENDING')];
    await boss().put(`${url}/order`).send({ keys: reordered }).expect(200);
    expect(await keysOf(project.id)).toEqual(reordered);
    expect((await keysOf(other.id))[0]).toBe('BLOCKED');
    await boss()
      .put(`${url}/order`)
      .send({ keys: reordered.slice(1) })
      .expect(409);

    // Copy: the column and the order come along; copying again repeats nothing.
    const copy = { fromProjectId: project.id };
    await boss().post(`/projects/${other.id}/board/copy`).send(copy).expect(200);
    await boss().post(`/projects/${other.id}/board/copy`).send(copy).expect(200);
    const copied = await keysOf(other.id);
    expect(copied).toHaveLength(reordered.length);
    expect(copied.slice(1)).toEqual(reordered.slice(1));
    expect(copied[0]).not.toBe(id);
  });

  it('puts a card in with what the column asks for, and the flow does not change', async () => {
    const { project, id, first, executor } = await scenario();
    const when = randomUUID();
    const columnId = await createColumn(project.id, {
      requires: ['SUBMISSION'],
      fields: [{ id: when, label: 'Enviar em', type: 'DATE', required: true, options: [] }],
    });
    await move(id, { to: 'APPROVED', expectedState: 'TODO' }).expect(200);
    expect((await first()).columnTargets).toEqual([columnId]);

    const put = { columnId, expectedState: 'APPROVED', values: { [when]: '2026-12-22' } };
    expect((await setColumn(id, put).expect(400)).body.message).toContain('arquivo da revisão');
    await boss()
      .put(`/projects/${project.id}/board/columns/${columnId}`)
      .send(
        columnDto({
          fields: [{ id: when, label: 'Enviar em', type: 'DATE', required: true, options: [] }],
        }),
      )
      .expect(200);
    expect((await setColumn(id, { ...put, values: {} }).expect(400)).body.message).toBe(
      'Preencha: Enviar em.',
    );
    await setColumn(id, put).expect(200);

    const card = await first();
    expect(card).toMatchObject({
      state: 'APPROVED',
      column: { id: columnId, title: 'Aguardar para envio' },
      columnTargets: ['APPROVED'],
    });

    // The executor was not given the column: neither its name nor its history reaches them.
    const theirs = (await http(ctx.app, executor.session).get(`/activities/${id}`).expect(200))
      .body;
    expect(theirs.column).toBeNull();
    expect(JSON.stringify(theirs)).not.toContain('Aguardar para envio');
    const mine = (await boss().get(`/activities/${id}`)).body;
    expect(mine.history[0]).toMatchObject({
      kind: 'COLUMN',
      data: {
        from: null,
        to: { id: columnId },
        values: [{ label: 'Enviar em', type: 'DATE', value: '2026-12-22' }],
      },
    });

    // Going on in the flow leaves the column behind.
    await move(id, { to: 'SENT_TO_CLIENT', expectedState: 'APPROVED' }).expect(200);
    expect((await first()).column).toBeNull();
  });

  it('who puts and who takes: a locked card stays, even for another admin', async () => {
    const { project, id, first } = await scenario();
    const helper = await userSession(ctx, UserRole.ADMIN);
    const pmo = await userSession(ctx, UserRole.PMO);
    const columnId = await createColumn(project.id, {
      put: { roles: ['PMO'], userIds: [] },
      view: admins,
      take: { roles: ['SUPERADMIN'], userIds: [] },
    });
    await move(id, { to: 'APPROVED', expectedState: 'TODO' }).expect(200);
    const put = { columnId, expectedState: 'APPROVED' };
    await setColumn(id, put, helper.session).expect(403);
    await setColumn(id, put, pmo.session).expect(200);

    const seen = await first(helper.session);
    expect(seen).toMatchObject({
      column: { id: columnId },
      columnLocked: true,
      actions: [],
      moves: [],
      columnTargets: [],
    });
    await setColumn(id, { columnId: null, expectedState: 'APPROVED' }, helper.session).expect(403);
    await move(id, { to: 'SENT_TO_CLIENT', expectedState: 'APPROVED' }, helper.session).expect(403);
    await http(ctx.app, helper.session)
      .post(`/activities/${id}/transitions`)
      .send({ action: 'SEND_TO_CLIENT', expectedState: 'APPROVED' })
      .expect(403);

    await setColumn(id, { columnId: null, expectedState: 'APPROVED' }).expect(200);
    expect((await first()).column).toBeNull();

    // Releasing the delivery takes a waiting card out of its column: the same lock applies.
    const other = (await scenario()).project;
    const cards = (await boss().get(`/activities?projectId=${other.id}`).expect(200)).body
      .items as Card[];
    const waiting = cards.find((c) => c.state === 'BLOCKED')!;
    const held = await createColumn(other.id, {
      title: 'Segurar',
      baseState: 'BLOCKED',
      take: { roles: ['SUPERADMIN'], userIds: [] },
    });
    await setColumn(waiting.id, { columnId: held, expectedState: 'BLOCKED' }).expect(200);
    await http(ctx.app, helper.session).post(`/activities/${waiting.id}/release`).expect(403);
    await boss().post(`/activities/${waiting.id}/release`).expect(200);
  });

  it('an executor uses a column only on their own task and only when it names them', async () => {
    const { project, id, executor } = await scenario();
    const stranger = await userSession(ctx, UserRole.PARTNER, (await createPartner(ctx)).id);
    const closed = await createColumn(project.id, { title: 'Fechada', baseState: 'TODO' });
    const open = await createColumn(project.id, {
      title: 'Em campo',
      baseState: 'TODO',
      put: { roles: ['PARTNER'], userIds: [] },
      take: { roles: ['PARTNER'], userIds: [] },
    });
    // A column they cannot see does not exist for them.
    await setColumn(id, { columnId: closed, expectedState: 'TODO' }, executor.session).expect(404);
    await setColumn(id, { columnId: open, expectedState: 'TODO' }, stranger.session).expect(404);
    const res = await setColumn(
      id,
      { columnId: open, expectedState: 'TODO' },
      executor.session,
    ).expect(200);
    expect(res.body.column).toEqual({ id: open, title: 'Em campo' });
    // Only executors take cards out of it: not even the admin does.
    await setColumn(id, { columnId: null, expectedState: 'TODO' }).expect(403);
    await setColumn(id, { columnId: null, expectedState: 'TODO' }, executor.session).expect(200);
    // Column of another step: refused.
    const sent = await createColumn(project.id, { title: 'Depois', baseState: 'SENT_TO_CLIENT' });
    await setColumn(id, { columnId: sent, expectedState: 'TODO' }).expect(400);
  });

  it('an admin drags straight into a column of a later step; deleting it frees the cards', async () => {
    const { project, id, first } = await scenario();
    const columnId = await createColumn(project.id);
    await move(id, { to: 'APPROVED', expectedState: 'TODO', columnId }).expect(200);
    expect(await first()).toMatchObject({ state: 'APPROVED', column: { id: columnId } });
    const config = (await boss().get(`/projects/${project.id}/board/config`).expect(200)).body;
    expect(config.columns).toEqual([expect.objectContaining({ id: columnId, cards: 1 })]);
    await boss().delete(`/projects/${project.id}/board/columns/${columnId}`).expect(200);
    expect(await first()).toMatchObject({ state: 'APPROVED', column: null });
  });

  it('a refused column undoes the whole move', async () => {
    const { project, id, first } = await scenario();
    const columnId = await createColumn(project.id, { put: nobody });
    await move(id, { to: 'APPROVED', expectedState: 'TODO', columnId }).expect(403);
    expect((await first()).state).toBe('TODO');
  });

  const problem = (over: Record<string, unknown> = {}) => ({
    expectedState: 'TODO',
    title: 'Falta a foto da base',
    raisedOn: todaySaoPaulo(),
    reportedTo: 'Fulano da vistoria',
    owner: 'CLIENT',
    ...over,
  });
  const solution = (over: Record<string, unknown> = {}) => ({
    solvedBy: 'Beltrano',
    solvedOn: todaySaoPaulo(),
    resolution: 'Foto enviada por e-mail',
    ...over,
  });

  it('Pendência: the executor opens, only an admin solves, and the deadline waits', async () => {
    const { project, id, siteId, executor, first } = await scenario();
    const column = await createColumn(project.id, { title: 'Prioridade', baseState: 'TODO' });
    await setColumn(id, { columnId: column, expectedState: 'TODO' }).expect(200);
    const before = await first();
    expect(before.dueDate).not.toBeNull();
    const theirs = http(ctx.app, executor.session);

    // The lock holds here too: who may not take the card out may not stop it either.
    expect((await theirs.get(`/activities/${id}`).expect(200)).body).toMatchObject({
      columnLocked: true,
      canOpenPendency: false,
    });
    await theirs.post(`/activities/${id}/pendency`).send(problem()).expect(403);
    await boss()
      .put(`/projects/${project.id}/board/columns/${column}`)
      .send(
        columnDto({
          title: 'Prioridade',
          baseState: 'TODO',
          take: { roles: ['ADMIN', 'PARTNER'], userIds: [] },
        }),
      )
      .expect(200);
    expect((await theirs.get(`/activities/${id}`).expect(200)).body).toMatchObject({
      canOpenPendency: true,
    });

    // Everything it must say.
    for (const missing of ['title', 'raisedOn', 'reportedTo', 'owner'])
      await theirs
        .post(`/activities/${id}/pendency`)
        .send(problem({ [missing]: undefined }))
        .expect(400);
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await theirs
      .post(`/activities/${id}/pendency`)
      .send(problem({ raisedOn: tomorrow }))
      .expect(400);

    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    await theirs.post(`/activities/${id}/pendency`).send(problem()).expect(200);
    expect(mail.mock.calls.map(([m]) => m.subject).join()).toContain('Pendência levantada');

    const stopped = await first();
    expect(stopped).toMatchObject({
      state: 'PENDING',
      actions: [],
      moves: [],
      canResolvePendency: true,
      pendency: { title: 'Falta a foto da base', returnsTo: 'TODO' },
    });
    // Nothing goes around it: start, the old issue route, the site flow.
    await theirs
      .post(`/activities/${id}/transitions`)
      .send({ action: 'START', expectedState: 'PENDING' })
      .expect(400);
    const [issue] = await ctx.ds.query(`SELECT id FROM issues WHERE activity_id = $1`, [id]);
    await boss().post(`/issues/${issue.id}/resolve`).send({}).expect(400);
    await boss().put(`/activities/${id}/flow`).send({ status: 'NOT_APPLICABLE' }).expect(400);
    await theirs.post(`/activities/${id}/pendency/resolve`).send(solution()).expect(403);

    // Stopped for a while: long past the deadline, it is still not late.
    await ctx.ds.query(`UPDATE issues SET created_at = now() - interval '14 days' WHERE id = $1`, [
      issue.id,
    ]);
    await ctx.ds.query(
      `UPDATE activities SET sla_due_date = sla_due_date - 14, planned_date = planned_date - 14 WHERE id = $1`,
      [id],
    );
    const waiting = await first();
    expect(waiting.overdue).toBe(false);

    // Dates must make sense, then it goes back to where it was, with the days given back.
    await boss()
      .post(`/activities/${id}/pendency/resolve`)
      .send(solution({ solvedOn: '2020-01-01' }))
      .expect(400);
    await boss()
      .post(`/activities/${id}/pendency/resolve`)
      .send(solution({ resolution: '' }))
      .expect(400);
    mail.mockClear();
    const res = await boss()
      .post(`/activities/${id}/pendency/resolve`)
      .send(solution())
      .expect(200);
    const holidayRows: { d: string }[] = await ctx.ds.query(
      `SELECT to_char(date, 'YYYY-MM-DD') AS d FROM holidays`,
    );
    const holidays = new Set(holidayRows.map((h) => h.d));
    const event = (res.body.history as { action: string; data: { businessDays: number } }[]).find(
      (h) => h.action === 'UNPEND',
    )!;
    expect(event.data.businessDays).toBeGreaterThanOrEqual(7);
    const expected = addBusinessDays(waiting.dueDate!, event.data.businessDays, holidays);
    expect(waiting.pendency!.dueDateIfSolvedToday).toBe(expected);
    expect(res.body).toMatchObject({
      state: 'TODO',
      dueDate: expected,
      slaDueDate: expected,
      column: { id: column, title: 'Prioridade' },
      pendency: null,
      pendencies: [
        {
          open: false,
          title: 'Falta a foto da base',
          reportedTo: 'Fulano da vistoria',
          solvedBy: 'Beltrano',
          solvedOn: todaySaoPaulo(),
          resolution: 'Foto enviada por e-mail',
        },
      ],
    });
    expect(mail.mock.calls.map(([m]) => m.subject).join()).toContain('Pendência resolvida');
    mail.mockRestore();
    await boss().post(`/activities/${id}/pendency/resolve`).send(solution()).expect(400);
    await boss().get(`/sites/${siteId}`).expect(200);
  });

  it('Pendência in progress goes back to progress; delivered work has none', async () => {
    const { id, first, executor } = await scenario();
    await move(id, { to: 'IN_PROGRESS', expectedState: 'TODO' }).expect(200);
    await boss()
      .post(`/activities/${id}/pendency`)
      .send(problem({ expectedState: 'IN_PROGRESS' }))
      .expect(200);
    // Same day: the deadline does not move.
    const due = (await first()).dueDate;
    await boss().post(`/activities/${id}/pendency/resolve`).send(solution()).expect(200);
    expect(await first()).toMatchObject({ state: 'IN_PROGRESS', dueDate: due });
    await move(id, { to: 'DELIVERED', expectedState: 'IN_PROGRESS' }).expect(200);
    const delivered = await first();
    expect(delivered.canOpenPendency).toBe(false);
    await http(ctx.app, executor.session)
      .post(`/activities/${id}/pendency`)
      .send(problem({ expectedState: 'DELIVERED' }))
      .expect(400);
  });

  it('isolation: another executor, the PMO, and the client of a confidential project', async () => {
    const { id, executor } = await scenario({ confidential: true, clientName: 'Operadora Aurora' });
    const stranger = await userSession(ctx, UserRole.PARTNER, (await createPartner(ctx)).id);
    const pmo = await userSession(ctx, UserRole.PMO);
    await http(ctx.app, stranger.session)
      .post(`/activities/${id}/pendency`)
      .send(problem())
      .expect(404);
    await http(ctx.app, pmo.session).post(`/activities/${id}/pendency`).send(problem()).expect(403);
    await boss()
      .post(`/activities/${id}/pendency`)
      .send(
        problem({ title: 'Operadora Aurora não liberou o acesso', reportedTo: 'Ana da Aurora' }),
      )
      .expect(200);
    for (const url of [`/activities/${id}`, '/activities/mine', '/issues', '/notifications']) {
      const body = (await http(ctx.app, executor.session).get(url).expect(200)).body;
      expect(JSON.stringify(body)).not.toContain('Aurora');
    }
  });
});
