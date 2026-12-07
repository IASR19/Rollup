import { createProject, http, setupApp, teardown, TestContext } from './helpers';

describe('Projects and catalog (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('creates a project with the default pipeline and rejection categories', async () => {
    const project = await createProject(ctx, { name: 'Projeto Alfa' });
    expect(project.pipeline.map((p) => [p.code, (p as any).slaBusinessDays])).toEqual([
      ['PRE-SOLUCAO', 5],
      ['PPI', 10],
    ]);
    const detail = await http(ctx.app, ctx.admin).get(`/projects/${project.id}`);
    expect(detail.body.rejectionCategories.map((c: any) => c.label)).toContain('Energia');

    const dup = await http(ctx.app, ctx.admin).post('/projects').send({
      name: 'Projeto Alfa',
      nickname: 'X1',
      clientName: 'Cliente',
      dependencyTrigger: 'INTERNAL_APPROVAL',
    });
    expect(dup.status).toBe(409);
  });

  it('changes the pipeline: adds a deliverable to existing sites, refuses removing one in progress', async () => {
    const project = await createProject(ctx);
    await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({ projectId: project.id, rows: [{ clientCode: 'P-1', siteCode: 'P1', uf: 'SP' }] });
    const types = (await http(ctx.app, ctx.admin).get('/catalog/deliverable-types')).body.items;
    const tssr = types.find((t: any) => t.code === 'TSSR');

    const items = [
      { deliverableTypeId: tssr.id, slaBusinessDays: 3 },
      ...project.pipeline.map((p) => ({
        deliverableTypeId: p.deliverableTypeId,
        slaBusinessDays: 5,
      })),
    ];
    const res = await http(ctx.app, ctx.admin)
      .put(`/projects/${project.id}/pipeline`)
      .send({ items });
    expect(res.status).toBe(200);
    expect(res.body.pipeline.map((p: any) => p.code)).toEqual(['TSSR', 'PRE-SOLUCAO', 'PPI']);
    const states = await ctx.ds.query(
      `SELECT dt.code, a.state FROM activities a JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
        JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
       WHERE a.project_id = $1 AND a.deleted_at IS NULL ORDER BY pd.position`,
      [project.id],
    );
    // TSSR is now first: it becomes A fazer and Pré-Solução goes back to blocked.
    expect(states.map((s: any) => `${s.code}:${s.state}`)).toEqual([
      'TSSR:TODO',
      'PRE-SOLUCAO:BLOCKED',
      'PPI:BLOCKED',
    ]);

    await ctx.ds.query(
      `UPDATE activities SET state = 'IN_PROGRESS' WHERE project_id = $1 AND deliverable_type_id = $2`,
      [project.id, tssr.id],
    );
    const refused = await http(ctx.app, ctx.admin)
      .put(`/projects/${project.id}/pipeline`)
      .send({ items: items.slice(1) });
    expect(refused.status).toBe(400);
    expect(refused.body.errorCode).toBe('PIPELINE_DELIVERABLE_IN_USE');
  });

  it('manages targets and refuses removing one that has sites', async () => {
    const project = await createProject(ctx);
    const t = await http(ctx.app, ctx.admin)
      .post(`/projects/${project.id}/targets`)
      .send({ month: '2026-06' });
    expect(t.status).toBe(201);
    await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [{ clientCode: 'T-1', siteCode: 'T1', uf: 'SP', target: '06/2026' }],
      });
    const del = await http(ctx.app, ctx.admin).delete(
      `/projects/${project.id}/targets/${t.body.id}`,
    );
    expect(del.status).toBe(400);
    expect(del.body.errorCode).toBe('TARGET_IN_USE');
  });

  it('exposes catalog reference data from the data migration', async () => {
    const scopes = await http(ctx.app, ctx.admin).get('/catalog/scopes');
    expect(scopes.body.items.map((s: any) => s.name)).toEqual(
      expect.arrayContaining(['Site novo', 'Expansão', 'Capacidade', 'Swap', 'Modernização']),
    );
    const holidays = await http(ctx.app, ctx.admin).get('/catalog/holidays');
    expect(holidays.body.items.length).toBeGreaterThanOrEqual(30);
  });
});
