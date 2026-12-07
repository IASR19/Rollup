import { UserRole } from '../src/common/types/cls-user';
import {
  createPartner,
  createProject,
  http,
  setupApp,
  teardown,
  TestContext,
  userSession,
} from './helpers';

describe('Tasks first, executors later (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('creates tasks without executor and assigns them by selection on the board', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [
        { line: 2, clientCode: 'AT-1', siteCode: 'AT001', uf: 'SP' },
        { line: 3, clientCode: 'AT-2', siteCode: 'AT002', uf: 'RJ' },
      ],
    });

    // Every step of every site exists, nobody assigned yet.
    const board = await admin.get(`/activities?projectId=${project.id}`).expect(200);
    const cards = board.body.items as {
      id: string;
      partner: unknown;
      site: { siteCode: string };
    }[];
    expect(cards).toHaveLength(2 * project.pipeline.length);
    expect(cards.every((c) => c.partner === null)).toBe(true);
    expect(board.body.unassigned).toBe(cards.length);

    const diego = await createPartner(ctx);
    const lia = await createPartner(ctx);
    const d = await userSession(ctx, UserRole.PARTNER, diego.id);
    const pick = cards.filter((c) => c.site.siteCode === 'AT001').map((c) => c.id);
    const res = await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: pick, partnerId: diego.id })
      .expect(200);
    expect(res.body).toMatchObject({ updated: pick.length, skipped: 0 });

    const after = await admin.get(`/activities?projectId=${project.id}`).expect(200);
    expect(after.body.unassigned).toBe(cards.length - pick.length);
    // The counter ignores the executor filter (it is shown next to it).
    const filtered = await admin.get(`/activities?projectId=${project.id}&partnerId=${diego.id}`);
    expect(filtered.body.items).toHaveLength(pick.length);
    expect(filtered.body.unassigned).toBe(cards.length - pick.length);

    // The executor sees exactly what was assigned, and was told in-app.
    const mine = await http(ctx.app, d.session).get('/activities/mine').expect(200);
    expect((mine.body.items as { id: string }[]).map((c) => c.id).sort()).toEqual([...pick].sort());
    const bell = await http(ctx.app, d.session).get('/notifications').expect(200);
    expect(JSON.stringify(bell.body)).toContain('novas atividades para você');

    // Reassign one task, then take the executor away from another.
    await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [pick[0]], partnerId: lia.id })
      .expect(200);
    await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [pick[1]], partnerId: null })
      .expect(200);
    const one = await admin.get(`/activities/${pick[0]}`).expect(200);
    expect(one.body.partner.id).toBe(lia.id);
    const history = await ctx.ds.query(
      `SELECT data FROM activity_events WHERE activity_id = $1 AND kind = 'ASSIGN' ORDER BY created_at`,
      [pick[0]],
    );
    expect(history.map((h: any) => [h.data.from, h.data.to])).toEqual([
      [null, diego.id],
      [diego.id, lia.id],
    ]);
    expect((await admin.get(`/activities/${pick[1]}`)).body.partner).toBeNull();

    // Delivered work keeps its executor.
    await ctx.ds.query(`UPDATE activities SET state = 'DELIVERED' WHERE id = $1`, [pick[0]]);
    const locked = await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [pick[0]], partnerId: diego.id })
      .expect(200);
    expect(locked.body).toMatchObject({ updated: 0, skipped: 1 });

    // Tasks of another project are refused as a whole.
    const other = await createProject(ctx);
    await admin.post('/sites/import/commit').send({
      projectId: other.id,
      rows: [{ line: 2, clientCode: 'OT-1', siteCode: 'OT001', uf: 'SP' }],
    });
    const foreign = (await admin.get(`/activities?projectId=${other.id}`)).body.items[0].id;
    const mixed = await admin.post('/activities/assign').send({
      projectId: project.id,
      activityIds: [pick[2] ?? pick[1], foreign],
      partnerId: diego.id,
    });
    expect(mixed.status).toBe(400);

    // Admin only.
    await http(ctx.app, d.session)
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [pick[1]], partnerId: diego.id })
      .expect(403);
  });

  it('a step added to the pipeline starts without executor, even when the site has one', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'NW-1', siteCode: 'NW001', uf: 'SP' }],
    });
    const [siteId] = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const partner = await createPartner(ctx);
    await admin
      .post('/sites/bulk')
      .send({
        projectId: project.id,
        siteIds: [siteId],
        action: 'ASSIGN_PARTNER',
        partnerId: partner.id,
      })
      .expect(200);

    const types = (await admin.get('/catalog/deliverable-types')).body.items;
    const tssr = types.find((t: any) => t.code === 'TSSR');
    await admin
      .put(`/projects/${project.id}/pipeline`)
      .send({
        items: [
          ...project.pipeline.map((p) => ({
            deliverableTypeId: p.deliverableTypeId,
            slaBusinessDays: 5,
          })),
          { deliverableTypeId: tssr.id, slaBusinessDays: 3 },
        ],
      })
      .expect(200);
    const rows = await ctx.ds.query(
      `SELECT a.deliverable_type_id, a.partner_id FROM activities a WHERE a.site_id = $1 AND a.deleted_at IS NULL`,
      [siteId],
    );
    const added = rows.find((r: any) => r.deliverable_type_id === tssr.id);
    expect(added.partner_id).toBeNull();
    expect(rows.filter((r: any) => r.partner_id === partner.id)).toHaveLength(
      project.pipeline.length,
    );
  });
});
