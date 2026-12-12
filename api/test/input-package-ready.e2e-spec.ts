import { UserRole } from '../src/common/types/cls-user';
import { InputPackageReadyFromFiles1797047778840 } from '../src/migrations/1797047778840-InputPackageReadyFromFiles';
import {
  createPartner,
  createProject,
  http,
  setupApp,
  teardown,
  TestContext,
  uploadSmall,
  userSession,
} from './helpers';

describe('An attachment makes the input package ready (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('a task attachment marks the site ready; marking it pending by hand still holds', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'PKG-1', siteCode: 'PKG001', uf: 'SP' }],
    });
    const [siteId] = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: [siteId],
      action: 'ASSIGN_PARTNER',
      partnerId: partner.id,
    });
    const card = async () =>
      (
        (await admin.get(`/activities?projectId=${project.id}`).expect(200)).body.items as {
          id: string;
          state: string;
          packageReady: boolean;
          slaDueDate: string | null;
        }[]
      ).find((c) => c.state === 'TODO')!;
    const before = await card();
    expect(before).toMatchObject({ packageReady: false, slaDueDate: null });

    // An attachment for this task only (e.g. the executive project of a new site).
    const up = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId, activityId: before.id },
      'projeto-executivo.pdf',
      Buffer.from('pdf'),
    );
    expect(up.status).toBe(200);
    const after = await card();
    expect(after.packageReady).toBe(true);
    expect(after.slaDueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The executor can start: the package is no longer missing.
    const mine = (await http(ctx.app, p.session).get('/activities/mine').expect(200)).body
      .items as { id: string; actions: string[] }[];
    expect(mine.find((c) => c.id === before.id)?.actions).toEqual(['START']);

    // Pending by hand stays pending, even with the file there and the site synced again.
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: [siteId], action: 'PACKAGE_NOT_READY' })
      .expect(200);
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: [siteId],
      action: 'ASSIGN_PARTNER',
      partnerId: partner.id,
    });
    expect((await card()).packageReady).toBe(false);

    // A new attachment marks it ready again.
    await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId },
      'fotos.pdf',
      Buffer.from('pdf2'),
    );
    expect((await card()).packageReady).toBe(true);
  });

  it('the data migration fixes sites that already had an attachment', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'PKG-9', siteCode: 'PKG009', uf: 'SP' }],
    });
    const [siteId] = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId },
      'a.pdf',
      Buffer.from('a'),
    );
    // As before this change: the file is there, the package was never marked ready.
    await ctx.ds.query(
      `UPDATE sites SET input_package_ready_at = NULL, stage = 'DEMAND' WHERE id = $1`,
      [siteId],
    );
    await ctx.ds.query(
      `UPDATE activities SET available_at = NULL, sla_due_date = NULL, planned_date = NULL WHERE site_id = $1`,
      [siteId],
    );

    const runner = ctx.ds.createQueryRunner();
    try {
      await new InputPackageReadyFromFiles1797047778840().up(runner);
    } finally {
      await runner.release();
    }

    const [site] = await ctx.ds.query(
      `SELECT input_package_ready_at IS NOT NULL AS ready, stage FROM sites WHERE id = $1`,
      [siteId],
    );
    expect(site).toEqual({ ready: true, stage: 'PACKAGE_READY' });
    // Same deadline as the app computes for a package marked ready today.
    const [todo] = await ctx.ds.query(
      `SELECT to_char(sla_due_date, 'YYYY-MM-DD') AS due, to_char(planned_date, 'YYYY-MM-DD') AS planned
         FROM activities WHERE site_id = $1 AND state = 'TODO'`,
      [siteId],
    );
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: [siteId], action: 'PACKAGE_NOT_READY' });
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: [siteId], action: 'PACKAGE_READY' });
    const [again] = await ctx.ds.query(
      `SELECT to_char(sla_due_date, 'YYYY-MM-DD') AS due FROM activities WHERE site_id = $1 AND state = 'TODO'`,
      [siteId],
    );
    expect(todo.due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todo).toEqual({ due: again.due, planned: again.due });
  });
});
