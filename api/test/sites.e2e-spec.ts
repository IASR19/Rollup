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

const UFS = ['SP', 'RJ', 'MG', 'BA', 'PR'];

function sheet(count: number, prefix = 'DEM') {
  return Array.from({ length: count }, (_, i) => ({
    line: i + 2,
    clientCode: `${prefix}-${String(i + 1).padStart(4, '0')}`,
    siteCode: `ST${String(i + 1).padStart(4, '0')}`,
    name: `Site ${i + 1}`,
    uf: UFS[i % UFS.length],
    city: 'Cidade Fictícia',
    structureType: i % 2 ? 'Rooftop' : 'Greenfield',
    latitude: '-23,55',
    longitude: '-46,63',
    scope: i % 3 ? 'Expansão' : 'Site novo',
    target: i % 2 ? '03/2026' : 'abr/2026',
    demandReceivedAt: '05/01/2026',
  }));
}

describe('Sites, import and bulk actions (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('imports 200 rows, creates targets and activities, and re-import does not duplicate', async () => {
    const project = await createProject(ctx);
    const rows = sheet(200);

    const preview = await http(ctx.app, ctx.admin)
      .post('/sites/import/validate')
      .send({ projectId: project.id, rows });
    expect(preview.status).toBe(200);
    expect(preview.body.summary).toMatchObject({ total: 200, create: 200, update: 0, invalid: 0 });
    expect(preview.body.summary.newTargets).toEqual(['2026-03', '2026-04']);

    const commit = await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({ projectId: project.id, rows });
    expect(commit.status).toBe(200);
    expect(commit.body.summary).toMatchObject({ created: 200, updated: 0 });

    const counts = await ctx.ds.query(
      `SELECT (SELECT COUNT(*)::int FROM sites WHERE project_id = $1) AS sites,
              (SELECT COUNT(*)::int FROM activities WHERE project_id = $1) AS activities,
              (SELECT COUNT(*)::int FROM activities WHERE project_id = $1 AND state = 'TODO') AS todo,
              (SELECT COUNT(*)::int FROM targets WHERE project_id = $1) AS targets`,
      [project.id],
    );
    // Pipeline Pré-Solução → PPI: first is A fazer, second blocked by the first.
    expect(counts[0]).toEqual({ sites: 200, activities: 400, todo: 200, targets: 2 });

    // Same sheet with two changes and one empty cell (keeps the value).
    const again = sheet(200);
    again[0].city = 'Outra Cidade';
    again[1].name = '';
    again[2].target = '05/2026';
    const preview2 = await http(ctx.app, ctx.admin)
      .post('/sites/import/validate')
      .send({ projectId: project.id, rows: again });
    expect(preview2.body.summary).toMatchObject({
      create: 0,
      update: 2,
      unchanged: 198,
      invalid: 0,
    });
    expect(preview2.body.rows[0].changes).toEqual(['city']);

    const commit2 = await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({ projectId: project.id, rows: again });
    expect(commit2.body.summary).toMatchObject({ created: 0, updated: 2 });
    const after = await ctx.ds.query(
      `SELECT s.client_code, s.city, s.name, t.month FROM sites s LEFT JOIN targets t ON t.id = s.target_id
        WHERE s.project_id = $1 AND s.client_code IN ('DEM-0001','DEM-0002','DEM-0003') ORDER BY s.client_code`,
      [project.id],
    );
    expect(after.map((r: any) => [r.city, r.name, r.month])).toEqual([
      ['Outra Cidade', 'Site 1', '2026-04'],
      ['Cidade Fictícia', 'Site 2', '2026-03'],
      ['Cidade Fictícia', 'Site 3', '2026-05'],
    ]);
    const total = await ctx.ds.query(`SELECT COUNT(*)::int AS n FROM sites WHERE project_id = $1`, [
      project.id,
    ]);
    expect(total[0].n).toBe(200);
  });

  it('reports invalid rows with line and field, and refuses to commit unless told to skip them', async () => {
    const project = await createProject(ctx);
    const rows = [
      ...sheet(3, 'BAD'),
      { line: 5, clientCode: 'BAD-0001', siteCode: 'X', uf: 'SP' }, // duplicated code
      { line: 6, clientCode: 'NEW-1', uf: 'ZZ', latitude: '200' },
      { line: 7, clientCode: 'NEW-2', siteCode: 'OK2', uf: 'sp', scope: 'Inexistente' },
      { line: 8, clientCode: 'NEW-3', siteCode: 'OK3', uf: 'rj' },
    ];
    const preview = await http(ctx.app, ctx.admin)
      .post('/sites/import/validate')
      .send({ projectId: project.id, rows });
    expect(preview.body.summary).toMatchObject({ total: 7, create: 3, invalid: 4 });
    const byLine = Object.fromEntries(preview.body.rows.map((r: any) => [r.line, r]));
    expect(byLine[2].errors[0].message).toContain('linhas 2, 5');
    expect(byLine[6].errors.map((e: any) => e.field).sort()).toEqual([
      'latitude',
      'siteCode',
      'uf',
    ]);
    expect(byLine[7].errors[0].field).toBe('scope');

    const refused = await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({ projectId: project.id, rows });
    expect(refused.status).toBe(400);
    expect(refused.body.errorCode).toBe('IMPORT_INVALID');

    const partial = await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({ projectId: project.id, rows, skipInvalid: true });
    expect(partial.status).toBe(200);
    expect(partial.body.summary).toMatchObject({ created: 3, skipped: 4 });
    expect(partial.body.errors).toHaveLength(4);
  });

  it('lists with filters and applies bulk actions with history', async () => {
    const project = await createProject(ctx);
    await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({ projectId: project.id, rows: sheet(10, 'BLK') });
    const partner = await createPartner(ctx);

    const sp = await http(ctx.app, ctx.admin).get(`/sites?projectId=${project.id}&uf=SP`);
    expect(sp.status).toBe(200);
    expect(sp.body.total).toBe(2);
    expect(sp.body.items[0].activities).toHaveLength(2);
    expect(sp.body.pipeline.map((p: any) => p.code)).toEqual(['PRE-SOLUCAO', 'PPI']);

    const search = await http(ctx.app, ctx.admin).get(
      `/sites?projectId=${project.id}&search=blk-000`,
    );
    expect(search.body.total).toBe(9);

    const ids = (await http(ctx.app, ctx.admin).get(`/sites/ids?projectId=${project.id}`)).body
      .ids as string[];
    expect(ids).toHaveLength(10);

    const assign = await http(ctx.app, ctx.admin)
      .post('/sites/bulk')
      .send({
        projectId: project.id,
        siteIds: ids.slice(0, 4),
        action: 'ASSIGN_PARTNER',
        partnerId: partner.id,
      });
    expect(assign.status).toBe(200);
    expect(assign.body.updated).toBe(8);

    const byPartner = await http(ctx.app, ctx.admin).get(
      `/sites?projectId=${project.id}&partnerId=${partner.id}`,
    );
    expect(byPartner.body.total).toBe(4);
    const none = await http(ctx.app, ctx.admin).get(
      `/sites?projectId=${project.id}&partnerId=none`,
    );
    expect(none.body.total).toBe(6);

    const dates = await http(ctx.app, ctx.admin)
      .post('/sites/bulk')
      .send({
        projectId: project.id,
        siteIds: ids.slice(0, 2),
        action: 'SET_DATES',
        projectDeliverableId: project.pipeline[0].id,
        plannedDate: '2026-01-02',
      });
    expect(dates.body.updated).toBe(2);
    const overdue = await http(ctx.app, ctx.admin).get(
      `/sites?projectId=${project.id}&overdue=true`,
    );
    expect(overdue.body.total).toBe(2);

    const ready = await http(ctx.app, ctx.admin)
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: ids.slice(0, 3), action: 'PACKAGE_READY' });
    expect(ready.body.updated).toBe(3);
    const stages = await http(ctx.app, ctx.admin).get(
      `/sites?projectId=${project.id}&stage=PACKAGE_READY`,
    );
    expect(stages.body.total).toBe(3);
    expect(stages.body.items[0].stageLabel).toBe('Pacote de entrada pronto');

    const detail = await http(ctx.app, ctx.admin).get(`/sites/${ids[0]}`);
    expect(detail.status).toBe(200);
    expect(detail.body.history.map((h: any) => h.kind).sort()).toEqual(
      ['ASSIGN', 'ASSIGN', 'DATES', 'RELEASE', 'STATE'].sort(),
    );

    const del = await http(ctx.app, ctx.admin)
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: [ids[9]], action: 'DELETE' });
    expect(del.body).toMatchObject({ updated: 1, skipped: 0 });
    expect((await http(ctx.app, ctx.admin).get(`/sites/${ids[9]}`)).status).toBe(404);
  });

  it('refuses sites of another project in bulk actions', async () => {
    const a = await createProject(ctx);
    const b = await createProject(ctx);
    await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({ projectId: a.id, rows: sheet(2, 'PA') });
    const ids = (await http(ctx.app, ctx.admin).get(`/sites/ids?projectId=${a.id}`)).body.ids;
    const res = await http(ctx.app, ctx.admin)
      .post('/sites/bulk')
      .send({ projectId: b.id, siteIds: ids, action: 'PACKAGE_READY' });
    expect(res.status).toBe(400);
  });

  it('keeps sites, projects and imports admin-only (the PMO only reads)', async () => {
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    const pmo = await userSession(ctx, UserRole.PMO);
    const project = await createProject(ctx);
    expect((await http(ctx.app, p.session).get(`/sites?projectId=${project.id}`)).status).toBe(403);
    expect((await http(ctx.app, p.session).get('/projects')).status).toBe(403);
    expect((await http(ctx.app, pmo.session).get(`/sites?projectId=${project.id}`)).status).toBe(
      200,
    );
    expect((await http(ctx.app, pmo.session).get('/projects')).status).toBe(200);
    for (const s of [p.session, pmo.session]) {
      expect(
        (
          await http(ctx.app, s)
            .post('/sites/import/validate')
            .send({ projectId: project.id, rows: sheet(1) })
        ).status,
      ).toBe(403);
    }
    // PMO reads filter names, but never the partner list.
    const lookups = await http(ctx.app, pmo.session).get('/lookups');
    expect(lookups.status).toBe(200);
    expect(lookups.body.partners).toBeUndefined();
    expect((await http(ctx.app, p.session).get('/lookups')).status).toBe(403);
  });
});
