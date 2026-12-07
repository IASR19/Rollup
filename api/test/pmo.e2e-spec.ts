import { UserRole } from '../src/common/types/cls-user';
import { createProject, http, setupApp, teardown, TestContext, userSession } from './helpers';

describe('PMO panel: import, numbers and bringing PMTS into a project (e2e)', () => {
  let ctx: TestContext;
  let project: Awaited<ReturnType<typeof createProject>>;

  const row = (pmts: string, extra: Record<string, unknown> = {}) => ({
    pmts,
    kind: 'AS',
    siteCode: `S${pmts}`,
    name: `Site ${pmts}`,
    uf: 'CE',
    city: 'Fortaleza',
    region: 'NE',
    latitude: -3.7319,
    longitude: -38.5267,
    metaMonth: '2027-01',
    stage: '10.WR PENDENTE',
    light: 'VERMELHO',
    daysInStage: 10,
    poProject: 'OK',
    poEquipment: 'NOK',
    pmtsType: 'FOOT PRINT',
    technology: '5G',
    frequencies: '3500',
    finalTechnologies: '3G:2100|4G:700|5G:3500',
    equipmentNotes: 'AAU 32T32R',
    ...extra,
  });
  const byPmts = async (query: string) => {
    const res = await http(ctx.app, ctx.admin).get(`/pmo/sites?${query}`).expect(200);
    return new Map<string, any>(res.body.items.map((i: any) => [i.pmts, i]));
  };

  beforeAll(async () => {
    ctx = await setupApp();
    project = await createProject(ctx);
  });
  afterAll(() => teardown(ctx));

  it('only the admin sees the panel', async () => {
    const pmo = await userSession(ctx, UserRole.PMO);
    await http(ctx.app, pmo.session).get('/pmo/summary').expect(403);
    await http(ctx.app, pmo.session)
      .post('/pmo/imports')
      .send({ fileName: 'x.xlsm', rows: [row('E2E1')] })
      .expect(403);
  });

  it('imports the sheet, counts and brings only new or changed PMTS', async () => {
    const admin = http(ctx.app, ctx.admin);
    const first = await admin
      .post('/pmo/imports')
      .send({
        fileName: 'painel.xlsm',
        rows: [
          row('E2E1', { kind: 'SN', metaMonth: '2026-12', poProject: 'NOK' }),
          row('E2E2'),
          row('E2E3'),
          row('E2E4', { uf: undefined, siteCode: undefined }),
        ],
      })
      .expect(200);
    expect(first.body).toMatchObject({ total: 4, added: 4, changed: 0, removed: 0 });

    const summary = await admin.get(`/pmo/summary?projectId=${project.id}`).expect(200);
    expect(summary.body.totals).toMatchObject({ total: 4, sn: 1, as: 3, recent: 4 });
    expect(summary.body.status).toEqual({ NEW: 4, UPDATED: 0, SYNCED: 0 });
    expect(summary.body.po.project).toEqual({ ok: 3, nok: 1, none: 0 });
    expect(summary.body.months).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: '2026-12', total: 1, sn: 1 })]),
    );
    // The goal filter narrows the numbers but keeps every month in the month bar.
    const december = await admin.get('/pmo/summary?metaMonth=2026-12').expect(200);
    expect(december.body.totals.total).toBe(1);
    expect(december.body.months.length).toBe(2);

    const list = await byPmts(`projectId=${project.id}`);
    expect(list.get('E2E2')).toMatchObject({
      status: 'NEW',
      scope: { existingTechnologies: '3G 2100 · 4G 700' },
    });

    const ids: string[] = (await admin.get(`/pmo/sites/ids?projectId=${project.id}`).expect(200))
      .body;
    expect(ids).toHaveLength(4);
    const pulled = await admin.post('/pmo/pull').send({ projectId: project.id, ids }).expect(200);
    expect(pulled.body).toMatchObject({ created: 3, linked: 3, alreadySynced: 0 });
    // The PMTS without UF and acronym cannot become a site: reported, not linked.
    expect(pulled.body.errors).toEqual([expect.objectContaining({ pmts: 'E2E4' })]);
    expect(pulled.body.newTargets).toEqual(['2026-12', '2027-01']);

    const [site] = await ctx.ds.query(
      `SELECT s.id, s.site_code, s.name, s.scope_detail, t.month FROM sites s
         LEFT JOIN targets t ON t.id = s.target_id
        WHERE s.project_id = $1 AND s.client_code = 'E2E2'`,
      [project.id],
    );
    expect(site).toMatchObject({ site_code: 'SE2E2', name: 'Site E2E2', month: '2027-01' });
    expect(site.scope_detail).toContain('Tecnologias existentes: 3G 2100 · 4G 700');
    expect(site.scope_detail).toContain('Tecnologia a instalar: 5G; Frequências a instalar: 3500');

    const synced = await byPmts(`projectId=${project.id}`);
    expect(synced.get('E2E2').status).toBe('SYNCED');
    expect(synced.get('E2E4').status).toBe('NEW');
    expect(synced.get('E2E2').projects).toEqual([{ id: project.id, name: project.name }]);

    // Next day: E2E1 only counts days (not a change), E2E2 moved stage, E2E3 left the sheet.
    const second = await admin
      .post('/pmo/imports')
      .send({
        fileName: 'painel-2.xlsm',
        rows: [
          row('E2E1', { kind: 'SN', metaMonth: '2026-12', poProject: 'NOK', daysInStage: 11 }),
          row('E2E2', {
            stage: '11.WR APROVAÇÃO',
            name: 'Site E2E2 novo nome',
            equipmentNotes: 'AAU 64T64R',
          }),
          row('E2E4', { uf: undefined, siteCode: undefined }),
        ],
      })
      .expect(200);
    expect(second.body).toMatchObject({ added: 0, changed: 1, unchanged: 2, removed: 1 });

    const after = await byPmts(`projectId=${project.id}&inSheet=all`);
    expect(after.get('E2E1').status).toBe('SYNCED');
    expect(after.get('E2E2')).toMatchObject({
      status: 'UPDATED',
      changes: ['Nome', 'Etapa', 'Escopo: equipamento (observação da obra)'],
    });
    expect(after.get('E2E3').inSheet).toBe(false);
    const recent = await byPmts(`projectId=${project.id}&recent=true`);
    expect([...recent.keys()]).toEqual(['E2E2']);

    // Selecting all only takes what can be pulled: E2E2 (changed) and E2E4 (still new).
    const selectable: string[] = (
      await admin.get(`/pmo/sites/ids?projectId=${project.id}`).expect(200)
    ).body;
    expect(selectable.sort()).toEqual([after.get('E2E2').id, after.get('E2E4').id].sort());

    // Pulling an up-to-date PMTS does nothing; the changed one updates its site, keeping the acronym.
    await ctx.ds.query(
      `UPDATE sites SET site_code = 'MANUAL1' WHERE project_id = $1 AND client_code = 'E2E2'`,
      [project.id],
    );
    const again = await admin
      .post('/pmo/pull')
      .send({ projectId: project.id, ids: [after.get('E2E1').id, after.get('E2E2').id] })
      .expect(200);
    expect(again.body).toMatchObject({ alreadySynced: 1, updated: 1, linked: 1, errors: [] });
    const [updated] = await ctx.ds.query(
      `SELECT id, site_code, name FROM sites WHERE project_id = $1 AND client_code = 'E2E2'`,
      [project.id],
    );
    expect(updated).toMatchObject({ site_code: 'MANUAL1', name: 'Site E2E2 novo nome' });
    const [detail] = await ctx.ds.query(`SELECT scope_detail FROM sites WHERE id = $1`, [
      updated.id,
    ]);
    expect(detail.scope_detail).toContain('Equipamento (observação da obra): AAU 64T64R');

    // The task of the site carries the whole scope, for whoever does the work.
    const [task] = await ctx.ds.query(
      `SELECT id FROM activities WHERE site_id = $1 AND deleted_at IS NULL LIMIT 1`,
      [updated.id],
    );
    const activity = await admin.get(`/activities/${task.id}`).expect(200);
    expect(activity.body.site.scopeDetail).toContain('Tipo de PMTS: FOOT PRINT');
    expect(activity.body.site.scopeDetail).toContain('AAU 64T64R');

    const ofSite = await admin.get(`/pmo/by-site/${updated.id}`).expect(200);
    expect(ofSite.body.pmo).toMatchObject({
      pmts: 'E2E2',
      stage: '11.WR APROVAÇÃO',
      outdated: false,
    });
    // A site that did not come from the sheet answers a JSON body too.
    const [other] = await ctx.ds.query(
      `INSERT INTO sites (project_id, client_code, site_code, uf) VALUES ($1, 'MANUAL-X', 'MX1', 'SP') RETURNING id`,
      [project.id],
    );
    expect((await admin.get(`/pmo/by-site/${other.id}`).expect(200)).body).toEqual({ pmo: null });

    const history = await admin.get('/pmo/imports').expect(200);
    expect(history.body.map((i: any) => i.fileName)).toEqual(['painel-2.xlsm', 'painel.xlsm']);
  });
});
