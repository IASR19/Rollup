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
    // A new item is born with the AI pre-review on only for the analysed documents.
    expect(res.body.pipeline.map((p: any) => p.aiReviewEnabled)).toEqual([false, true, true]);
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
  it('stores aiReviewEnabled per pipeline item', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    const detail0 = await admin.get(`/projects/${project.id}`).expect(200);
    // Pré-Solução and PPI are born on (spec §6.1; harmless without premises).
    expect(detail0.body.pipeline.map((s: any) => [s.code, s.aiReviewEnabled])).toEqual([
      ['PRE-SOLUCAO', true],
      ['PPI', true],
    ]);

    const items = detail0.body.pipeline.map((s: any, i: number) => ({
      deliverableTypeId: s.deliverableTypeId,
      slaBusinessDays: s.slaBusinessDays,
      aiReviewEnabled: i === 0,
    }));
    const put = await admin.put(`/projects/${project.id}/pipeline`).send({ items }).expect(200);
    expect(put.body.pipeline.map((s: any) => s.aiReviewEnabled)).toEqual([true, false]);
    const got = await admin.get(`/projects/${project.id}`).expect(200);
    expect(got.body.pipeline.map((s: any) => s.aiReviewEnabled)).toEqual([true, false]);

    // Omitting the flag keeps the current value.
    const keep = items.map(({ aiReviewEnabled: _a, ...rest }: any) => rest);
    const again = await admin.put(`/projects/${project.id}/pipeline`).send({ items: keep });
    expect(again.body.pipeline.map((s: any) => s.aiReviewEnabled)).toEqual([true, false]);
  });

  it('returns aiReviewCapable per pipeline item', async () => {
    const admin = http(ctx.app, ctx.admin);
    const project = await createProject(ctx);
    const types = (await admin.get('/catalog/deliverable-types')).body.items;
    const tssr = types.find((t: any) => t.code === 'TSSR');
    const put = await admin
      .put(`/projects/${project.id}/pipeline`)
      .send({
        items: [
          { deliverableTypeId: tssr.id, slaBusinessDays: 3 },
          ...project.pipeline.map((p) => ({
            deliverableTypeId: p.deliverableTypeId,
            slaBusinessDays: 5,
          })),
        ],
      })
      .expect(200);
    expect(put.body.pipeline.map((s: any) => [s.code, s.aiReviewCapable])).toEqual([
      ['TSSR', false],
      ['PRE-SOLUCAO', true],
      ['PPI', true],
    ]);
    const got = await admin.get(`/projects/${project.id}`).expect(200);
    expect(got.body.pipeline.map((s: any) => [s.code, s.aiReviewCapable])).toEqual([
      ['TSSR', false],
      ['PRE-SOLUCAO', true],
      ['PPI', true],
    ]);
  });
});
