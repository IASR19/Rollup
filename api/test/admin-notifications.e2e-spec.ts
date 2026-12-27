import { UserRole } from '../src/common/types/cls-user';
import { ActivityReportService } from '../src/modules/notifications/activity-report.service';
import {
  createPartner,
  createProject,
  CRON_SECRET,
  http,
  setupApp,
  teardown,
  TestContext,
  uploadSmall,
  userSession,
} from './helpers';

type Person = Awaited<ReturnType<typeof userSession>>;

// Monday: the report of the day is about Sunday 07/03 and the weekly one about 01/03 to 07/03.
const MONDAY = '2027-03-08';
const SUNDAY_NIGHT = '2027-03-07T23:30:00-03:00';

describe('Admin notifications: who receives deliveries and reports (e2e)', () => {
  let ctx: TestContext;
  let on: Person;
  let off: Person;
  let pmo: Person;
  let executor: Person;
  let activityId: string;

  const bell = async (p: Person) =>
    (await http(ctx.app, p.session).get('/notifications')).body.items as {
      kind: string;
      title: string;
      body: string;
      createdAt: string;
    }[];
  const kinds = async (p: Person) => (await bell(p)).map((n) => n.kind);
  const move = (action: string, expectedState: string) =>
    http(ctx.app, executor.session)
      .post(`/activities/${activityId}/transitions`)
      .send({ action, expectedState });
  const report = () => ctx.app.get(ActivityReportService);

  beforeAll(async () => {
    ctx = await setupApp();
    on = await userSession(ctx, UserRole.ADMIN);
    off = await userSession(ctx, UserRole.ADMIN);
    pmo = await userSession(ctx, UserRole.PMO);
    const partner = await createPartner(ctx, 'Thales');
    executor = await userSession(ctx, UserRole.PARTNER, partner.id);
    const admin = http(ctx.app, ctx.admin);
    const project = await createProject(ctx);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'NOT-1', siteCode: 'NT001', uf: 'SP' }],
    });
    const siteIds = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids;
    const bulk = { projectId: project.id, siteIds };
    await admin
      .post('/sites/bulk')
      .send({ ...bulk, action: 'ASSIGN_PARTNER', partnerId: partner.id });
    await admin.post('/sites/bulk').send({ ...bulk, action: 'PACKAGE_READY' });
    activityId = (
      await admin.get(
        `/activities?projectId=${project.id}&projectDeliverableId=${project.pipeline[0].id}`,
      )
    ).body.items[0].id;
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('every admin starts with everything on; an admin turns it off for another, no sign-out', async () => {
    const list = (await http(ctx.app, ctx.admin).get('/users')).body.items;
    const all = { deliveries: true, dailyReport: true, weeklyReport: true };
    expect(list.find((u: any) => u.id === off.id).notifications).toEqual(all);
    expect(list.find((u: any) => u.id === pmo.id).notifications).toBeNull();

    const res = await http(ctx.app, on.session).patch(`/users/${off.id}`).send({
      notifyDeliveries: false,
      notifyDailyReport: false,
    });
    expect(res.status).toBe(200);
    expect(res.body.notifications).toEqual({ ...all, deliveries: false, dailyReport: false });
    expect((await http(ctx.app, off.session).get('/users')).status).toBe(200);
  });

  it('refuses other roles, and changes to a superadmin by an ordinary admin', async () => {
    const body = { notifyDeliveries: false };
    const admin = http(ctx.app, ctx.admin);
    expect((await admin.patch(`/users/${pmo.id}`).send(body)).status).toBeGreaterThanOrEqual(400);
    expect((await http(ctx.app, pmo.session).patch(`/users/${on.id}`).send(body)).status).toBe(403);
    const superId = (await admin.get('/users')).body.items.find((u: any) => u.superAdmin).id;
    expect((await http(ctx.app, on.session).patch(`/users/${superId}`).send(body)).status).toBe(
      403,
    );
  });

  it('a delivery reaches only the admins who have it on', async () => {
    expect((await move('START', 'TODO')).status).toBeLessThan(300);
    await uploadSmall(
      ctx,
      executor.session,
      { activityId, purpose: 'SUBMISSION' },
      'pre-solucao.xlsx',
      Buffer.from('x'),
    );
    const res = await move('DELIVER', 'IN_PROGRESS');
    expect(res.status).toBeLessThan(300);
    expect(await kinds(on)).toContain('DELIVERED');
    expect(await kinds(off)).not.toContain('DELIVERED');
    expect(await kinds(pmo)).toEqual([]);
  });

  it('reports go to who has them on, count late-night work, and only once', async () => {
    await ctx.ds.query(`UPDATE activity_events SET created_at = $1 WHERE activity_id = $2`, [
      SUNDAY_NIGHT,
      activityId,
    ]);
    // Main admin and `on` get both; `off` only the weekly one.
    expect(await report().sendDue(MONDAY)).toEqual({ daily: 2, weekly: 3 });
    const mine = await bell(on);
    const daily = mine.find((n) => n.kind === 'DAILY_REPORT')!;
    expect(daily.title).toBe('Relatório diário de 07/03');
    expect(daily.body).toContain('• 1 atividade(s) entregue(s) para revisão');
    expect(daily.body).toMatch(/• NT001 · .+: Thales/);
    const weekly = mine.find((n) => n.kind === 'WEEKLY_REPORT')!;
    expect(weekly.title).toBe('Relatório semanal de 01/03 a 07/03');
    expect(weekly.body).toContain('• domingo, 07/03: 1');
    expect((await kinds(off)).filter((k) => k.endsWith('_REPORT'))).toEqual(['WEEKLY_REPORT']);

    // Rows are stamped with the real clock: move them to that Monday, then run the cron again.
    await ctx.ds.query(`UPDATE notifications SET created_at = $1 WHERE kind LIKE '%\\_REPORT'`, [
      `${MONDAY}T03:00:00-03:00`,
    ]);
    expect(await report().sendDue(MONDAY)).toEqual({ daily: 0, weekly: 0 });
    // Tuesday: no weekly report.
    expect(await report().sendDue('2027-03-09')).toMatchObject({ daily: 2, weekly: 0 });
  });

  it('the first cron ever sends the weekly report on any day; after that, only on Mondays', async () => {
    await ctx.ds.query(`DELETE FROM notifications WHERE kind LIKE '%\\_REPORT'`);
    expect(await report().sendDue('2027-03-10')).toMatchObject({ weekly: 3 });
    expect(await report().sendDue('2027-03-11')).toMatchObject({ weekly: 0 });
  });

  it('the deploy sends the first weekly report once, and the next morning does not repeat it', async () => {
    await ctx.ds.query(`DELETE FROM notifications WHERE kind LIKE '%\\_REPORT'`);
    const first = () => http(ctx.app).get('/cron/first-weekly-report');
    // Two at the same time: only one sends (MAIL_DRIVER=log: no e-mail goes out in the tests).
    const both = (await Promise.all([first(), first()])).map((r) => r.body.recipients).sort();
    expect(both).toEqual([0, 3]);
    expect((await first()).body).toEqual({ recipients: 0, emailsSent: 0 });
    await ctx.ds.query(
      `UPDATE notifications SET created_at = '2027-03-07T18:00:00-03:00' WHERE kind = 'WEEKLY_REPORT'`,
    );
    expect(await report().sendDue(MONDAY)).toEqual({ daily: 2, weekly: 0 });
    expect(await report().sendDue('2027-03-15')).toMatchObject({ weekly: 3 });
  });

  it('the reports cron asks for the secret', async () => {
    const call = () => http(ctx.app).get('/cron/reports');
    expect((await call()).status).toBe(401);
    expect((await call().set('Authorization', 'Bearer errado')).status).toBe(401);
    const ok = await call().set('Authorization', `Bearer ${CRON_SECRET}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toHaveProperty('daily');
  });

  it('sent on a Monday, it covers the week that has just ended', async () => {
    await report().sendWeeklyNow({ today: MONDAY });
    expect((await bell(on)).map((n) => n.title)).toContain('Relatório semanal de 01/03 a 07/03');
  });

  it('an admin sends the weekly report by hand, to who has it on, and sees who got the e-mail', async () => {
    const url = '/notifications/weekly-report';
    expect((await http(ctx.app, pmo.session).post(url)).status).toBe(403);
    expect((await http(ctx.app, executor.session).post(url)).status).toBe(403);
    await http(ctx.app, ctx.admin).patch(`/users/${on.id}`).send({ notifyWeeklyReport: false });
    const before = (await kinds(on)).filter((k) => k === 'WEEKLY_REPORT').length;
    const res = await http(ctx.app, ctx.admin).post(url);
    expect(res.status).toBe(200);
    // MAIL_DRIVER=log in the tests: the e-mail does not go out, and the answer says so.
    const sent = res.body.recipients;
    expect(sent).toHaveLength(2);
    expect(sent).toContainEqual(expect.objectContaining({ id: off.id, emailSent: false }));
    expect((await kinds(on)).filter((k) => k === 'WEEKLY_REPORT')).toHaveLength(before);
  });

  it('a delivery taken back does not count', async () => {
    await ctx.ds.query(`DELETE FROM notifications WHERE kind LIKE '%\\_REPORT'`);
    expect((await move('RECALL', 'DELIVERED')).status).toBeLessThan(300);
    await ctx.ds.query(
      `UPDATE activity_events SET created_at = '2027-03-07T23:40:00-03:00' WHERE activity_id = $1 AND action = 'RECALL'`,
      [activityId],
    );
    await report().sendDue(MONDAY);
    const daily = (await bell(on)).find((n) => n.kind === 'DAILY_REPORT');
    expect(daily?.body ?? '').not.toContain('entregue(s)');
  });
});
