import { UserRole } from '../src/common/types/cls-user';
import {
  allKeys,
  createPartner,
  createProject,
  http,
  setupApp,
  teardown,
  TestContext,
  uploadSmall,
  userSession,
} from './helpers';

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

  it('only the admin imports the sheet; the PMO reads the numbers', async () => {
    const pmo = await userSession(ctx, UserRole.PMO);
    await http(ctx.app, pmo.session).get('/pmo/summary').expect(200);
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
          row('E2E1', { kind: 'SN', metaMonth: '2026-12', poProject: 'NOK', coverage: 'Indoor' }),
          row('E2E2'),
          row('E2E3', {
            stage: '08.LICENCIAMENTO',
            wrSent: true,
            wrApproved: true,
            ppiDone: true,
          }),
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
    expect(pulled.body).toMatchObject({
      created: 3,
      linked: 3,
      alreadySynced: 0,
      solutionDone: 1,
      ppiDone: 1,
    });
    // The board card carries SN/AS and the coverage of the sheet row the site came from.
    const board = await admin.get(`/activities?projectId=${project.id}`).expect(200);
    const siteOf = (code: string) =>
      (
        board.body.items as {
          site: { clientCode: string; kind: string | null; coverage: string | null };
        }[]
      ).find((c) => c.site.clientCode === code)?.site;
    expect(siteOf('E2E1')).toMatchObject({ kind: 'SN', coverage: 'Indoor' });
    expect(siteOf('E2E2')).toMatchObject({ kind: 'AS', coverage: null });
    // The sheet validated WR and PPI (even before the stage number says so): both come as done.
    const solution = await ctx.ds.query(
      `SELECT s.client_code, dt.code, a.state FROM activities a
         JOIN sites s ON s.id = a.site_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE s.project_id = $1 AND s.client_code IN ('E2E2', 'E2E3')
        ORDER BY s.client_code, dt.code`,
      [project.id],
    );
    expect(solution).toEqual([
      { client_code: 'E2E2', code: 'PPI', state: expect.not.stringMatching(/PRE_COMPLETED/) },
      {
        client_code: 'E2E2',
        code: 'PRE-SOLUCAO',
        state: expect.not.stringMatching(/PRE_COMPLETED/),
      },
      { client_code: 'E2E3', code: 'PPI', state: 'PRE_COMPLETED' },
      { client_code: 'E2E3', code: 'PRE-SOLUCAO', state: 'PRE_COMPLETED' },
    ]);
    // Status interno: where each document is on the board (null: not a site anywhere / no BOQ step).
    const internal = await byPmts('');
    expect(internal.get('E2E3').internal).toEqual({ wr: 'DONE', ppi: 'DONE', boq: null });
    expect(internal.get('E2E4').internal).toEqual({ wr: null, ppi: null, boq: null });
    expect(internal.get('E2E2').internal.wr).not.toBeNull();
    // Sent to the client on the board while the sheet still says "Fazer Pré-Solução".
    const setWr = (state: string) =>
      ctx.ds.query(
        `UPDATE activities a SET state = $2 FROM sites s, deliverable_types dt
          WHERE s.id = a.site_id AND dt.id = a.deliverable_type_id
            AND s.project_id = $1 AND s.client_code = 'E2E2' AND dt.code = 'PRE-SOLUCAO'`,
        [project.id, state],
      );
    const [wrCard]: { state: string }[] = await ctx.ds.query(
      `SELECT a.state FROM activities a JOIN sites s ON s.id = a.site_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE s.project_id = $1 AND s.client_code = 'E2E2' AND dt.code = 'PRE-SOLUCAO'`,
      [project.id],
    );
    await setWr('SENT_TO_CLIENT');
    const withClient = await byPmts('nextStep=SOLUTION&boardWr=CLIENT');
    expect([...withClient.keys()]).toEqual(['E2E2']);
    expect(withClient.get('E2E2').internal.wr).toBe('CLIENT');
    const offBoard = await byPmts('boardWr=none');
    expect([...offBoard.keys()]).toEqual(['E2E4']);
    await http(ctx.app, ctx.admin).get('/pmo/sites?boardWr=WRONG').expect(400);
    await setWr(wrCard.state);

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

    const solutionToDo = await byPmts(`nextStep=SOLUTION`);
    expect([...solutionToDo.keys()].sort()).toEqual(['E2E1', 'E2E2', 'E2E4']);
    const nextSteps = (await admin.get('/pmo/summary').expect(200)).body.nextSteps;
    expect(nextSteps).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: 'DONE', total: 1 })]),
    );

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
          row('E2E1', {
            kind: 'SN',
            metaMonth: '2026-12',
            poProject: 'NOK',
            coverage: 'Indoor',
            daysInStage: 11,
          }),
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
      changes: ['Nome', 'Etapa', 'O que falta', 'Escopo: equipamento (observação da obra)'],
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

  it('a confidential project hides the client from the executor; the meeting report names nobody', async () => {
    const admin = http(ctx.app, ctx.admin);
    const secret = await createProject(ctx, {
      confidential: true,
      nickname: 'Projeto Sigilo',
      clientName: 'Operadora Fictícia',
    });
    await admin
      .post('/pmo/imports')
      .send({
        fileName: 'painel-3.xlsm',
        rows: [
          row('E2E9', {
            cabinetOwner: 'OPERADORA FICTICIA',
            cityBandwidth: '4G_700;10;4G_1800;15',
            siteNotes: 'Chave com a operadora fictícia; portão 2',
          }),
        ],
      })
      .expect(200);
    const [pmo] = await ctx.ds.query(`SELECT id FROM pmo_sites WHERE pmts = 'E2E9'`);
    await admin
      .post('/pmo/pull')
      .send({ projectId: secret.id, ids: [pmo.id] })
      .expect(200);
    const [site] = await ctx.ds.query(
      `SELECT id FROM sites WHERE project_id = $1 AND client_code = 'E2E9'`,
      [secret.id],
    );
    const partner = await createPartner(ctx);
    await admin
      .post('/sites/bulk')
      .send({
        projectId: secret.id,
        siteIds: [site.id],
        action: 'ASSIGN_PARTNER',
        partnerId: partner.id,
      })
      .expect(200);
    const [task] = await ctx.ds.query(
      `SELECT id FROM activities WHERE site_id = $1 AND deleted_at IS NULL LIMIT 1`,
      [site.id],
    );

    const full = (await admin.get(`/activities/${task.id}`).expect(200)).body.site.scopeDetail;
    expect(full).toContain('Detentora do gabinete: OPERADORA FICTICIA');
    expect(full).toContain('Banda por frequência (município): 4G 700 (10 MHz) · 4G 1800 (15 MHz)');

    const executor = await userSession(ctx, UserRole.PARTNER, partner.id);
    const seen = (await http(ctx.app, executor.session).get(`/activities/${task.id}`).expect(200))
      .body.site.scopeDetail as string;
    expect(seen).not.toMatch(/fict[ií]cia/i);
    expect(seen).not.toContain('Detentora do gabinete');
    expect(seen).toContain('Observação do site: Chave com a [cliente]; portão 2');

    // "Exportar para reunião": admin and PMO (read-only), says whether someone executes but never who.
    const pmoUser = await userSession(ctx, UserRole.PMO);
    await http(ctx.app, pmoUser.session).get(`/projects/${secret.id}/meeting-report`).expect(200);
    await http(ctx.app, executor.session).get(`/projects/${secret.id}/meeting-report`).expect(403);
    const report = (await admin.get(`/projects/${secret.id}/meeting-report`).expect(200)).body;
    expect(report.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(report.sites).toEqual([
      expect.objectContaining({ id: site.id, clientCode: 'E2E9', pmoNextStep: expect.any(String) }),
    ]);
    expect(report.activities).toHaveLength(secret.pipeline.length);
    expect(report.activities.every((a: { hasExecutor: boolean }) => a.hasExecutor)).toBe(true);
    const keys = allKeys(report);
    expect(keys.has('partnerId')).toBe(false);
    expect(keys.has('partner')).toBe(false);
    expect(JSON.stringify(report)).not.toContain(partner.name);
  });

  it('the Painel cut, slicers with several values, and the Painel replica for the PMO account', async () => {
    const admin = http(ctx.app, ctx.admin);
    const fired = { rolloutStatus: 'Disparado Implantação' };
    await admin
      .post('/pmo/imports')
      .send({
        fileName: 'painel-4.xlsm',
        rows: [
          row('PA1', {
            ...fired,
            kind: 'SN',
            inPanel: true,
            stage: '09.VISTORIA',
            projectYear: '2026',
            ovbk: 'ORCAMENTO',
            surveyVendor: 'Vendor A',
            installerVendor: 'Vendor B',
          }),
          row('PA2', {
            ...fired,
            kind: 'SN',
            inPanel: true,
            uf: 'PE',
            stage: '13.AQS+PO+OBRA',
            projectYear: '2027',
            wrSent: true,
            wrApproved: true,
            ppiDone: true,
          }),
          // In the BASE but out of the Painel's SN/AS tabs.
          row('PA3', { kind: 'SN', inPanel: false }),
          row('PA4', { ...fired, inPanel: true, uf: 'BA', metaMonth: undefined }),
        ],
      })
      .expect(200);

    const summary = (await admin.get('/pmo/summary').expect(200)).body;
    expect(summary.totals).toMatchObject({ total: 3, outOfPanel: 1 });
    expect((await admin.get('/pmo/summary?cut=all').expect(200)).body.totals.total).toBe(4);
    expect(summary.esteira.SN).toHaveLength(23);

    const keys = async (query: string) => [...(await byPmts(query)).keys()].sort();
    expect(await keys('uf=CE&uf=PE')).toEqual(['PA1', 'PA2']);
    expect(await keys('uf=CE&uf=PE&cut=all')).toEqual(['PA1', 'PA2', 'PA3']);
    expect(await keys('metaMonth=none')).toEqual(['PA4']);
    expect(await keys('projectYear=2027&projectYear=2028')).toEqual(['PA2']);
    expect(await keys('ovbk=none&kind=SN')).toEqual(['PA2']);
    await admin.get('/pmo/sites?metaMonth=2027-13').expect(400);

    // The PMO account reads the Painel and the PMTS list (read-only), but brings nothing.
    const pmo = http(ctx.app, (await userSession(ctx, UserRole.PMO)).session);
    const panel = (await pmo.get('/pmo/panel?kind=SN&uf=CE').expect(200)).body;
    expect(panel.total).toBe(1);
    expect(panel.importedAt).toEqual(expect.any(String));
    const stage = (key: string) => panel.esteira.SN.find((s: any) => s.key === key);
    expect(stage('scope')).toMatchObject({ ok: 1, nok: 0 });
    expect(stage('survey')).toMatchObject({ label: 'Proj. Exec', ok: 0, nok: 1 });
    const slicer = (key: string) => panel.slicers.find((s: any) => s.key === key).items;
    expect(slicer('uf')).toEqual([
      { value: 'CE', hasData: true },
      { value: 'PE', hasData: true },
    ]);
    expect(slicer('projectYear')).toEqual([
      { value: '2026', hasData: true },
      { value: '2027', hasData: false },
    ]);
    const all = (await pmo.get('/pmo/panel?kind=SN').expect(200)).body;
    expect(all.esteira.SN.find((s: any) => s.key === 'survey')).toMatchObject({ ok: 1, nok: 1 });
    expect(allKeys(all).has('pmts')).toBe(false);
    // "Mostrar: os que saíram da planilha" also applies to the slicers (E2E1-4 and E2E9 left).
    expect((await pmo.get('/pmo/panel?inSheet=no').expect(200)).body.total).toBe(5);
    // Not a list: no pagination.
    await pmo.get('/pmo/panel?page=2').expect(400);
    await pmo.get('/pmo/summary').expect(200);
    await pmo.get('/pmo/sites').expect(200);
    await pmo.post('/pmo/pull').send({}).expect(403);
    const executor = await userSession(ctx, UserRole.PARTNER, (await createPartner(ctx)).id);
    await http(ctx.app, executor.session).get('/pmo/panel').expect(403);
  });

  it('executive project: to check, missing or in hand, marked by the admin only while it is our Pré-Solução', async () => {
    const admin = http(ctx.app, ctx.admin);
    const sheet = (name: string) =>
      admin
        .post('/pmo/imports')
        .send({
          fileName: 'painel-ep.xlsm',
          rows: [
            row('EP1', { name }),
            row('EP2', { stage: '18.PO', wrSent: true, wrApproved: true, ppiDone: true }),
            row('EP3'),
          ],
        })
        .expect(200);
    await sheet('Site EP1');
    let list = await byPmts('search=EP');
    type Pmts = { id: string; nextStep: string; executiveProject: unknown };
    const ep1 = list.get('EP1') as Pmts;
    const ep2 = list.get('EP2') as Pmts;
    const ep3 = list.get('EP3') as Pmts;
    expect(ep1.nextStep).toBe('SOLUTION');
    // Nobody looked yet.
    expect(ep1.executiveProject).toEqual({ status: 'TO_CHECK', at: null, by: null });

    const mark = (id: string, status: unknown) =>
      admin.patch(`/pmo/sites/${id}/executive-project`).send({ status });
    const marked = await mark(ep1.id, 'HAVE').expect(200);
    expect(marked.body.executiveProject).toMatchObject({ status: 'HAVE', by: expect.any(String) });
    expect(marked.body.executiveProject.at).toBeTruthy();
    // Looked, and it does not exist: ask the client for it.
    await mark(ep3.id, 'MISSING').expect(200);

    // Not our turn: the documentation of EP2 is done.
    const refused = await mark(ep2.id, 'HAVE').expect(400);
    expect(refused.body.errorCode).toBe('PMO_NOT_IN_SOLUTION');
    await mark('00000000-0000-4000-8000-000000000000', 'HAVE').expect(404);
    await mark(ep1.id, 'sim').expect(400);
    // The old yes/no body is refused.
    await admin.patch(`/pmo/sites/${ep1.id}/executive-project`).send({ has: true }).expect(400);

    // The PMO account reads the mark but cannot change it.
    const pmo = http(ctx.app, (await userSession(ctx, UserRole.PMO)).session);
    await pmo
      .patch(`/pmo/sites/${ep1.id}/executive-project`)
      .send({ status: 'MISSING' })
      .expect(403);
    const seen = (await pmo.get('/pmo/sites?search=EP1').expect(200)).body.items[0];
    expect(seen.executiveProject.status).toBe('HAVE');

    // Filter by each mark (only the ones waiting for our Pré-Solução).
    const keys = async (status: string) => [
      ...(await byPmts(`search=EP&executiveProject=${status}`)).keys(),
    ];
    expect(await keys('HAVE')).toEqual(['EP1']);
    expect(await keys('MISSING')).toEqual(['EP3']);
    expect(await keys('TO_CHECK')).toEqual([]);
    await admin.get('/pmo/sites?executiveProject=yes').expect(400);

    // The sites of a project show the mark of their PMTS, and filter by it.
    const epProject = await createProject(ctx);
    await admin
      .post('/pmo/pull')
      .send({ projectId: epProject.id, ids: [ep1.id, ep2.id, ep3.id] })
      .expect(200);
    type SiteItem = { clientCode: string; pmo: { executiveProject: { status: string } } | null };
    const sites = async (query = '') =>
      (await pmo.get(`/sites?projectId=${epProject.id}${query}`).expect(200)).body
        .items as SiteItem[];
    const byCode = new Map((await sites()).map((s) => [s.clientCode, s.pmo]));
    expect(byCode.get('EP1')).toMatchObject({
      id: ep1.id,
      nextStep: 'SOLUTION',
      executiveProject: { status: 'HAVE', by: expect.any(String) },
    });
    expect(byCode.get('EP2')).toMatchObject({ nextStep: 'DONE' });
    expect(byCode.get('EP3')?.executiveProject.status).toBe('MISSING');
    expect((await sites('&executiveProject=MISSING')).map((s) => s.clientCode)).toEqual(['EP3']);
    await pmo.get(`/sites?projectId=${epProject.id}&executiveProject=yes`).expect(400);

    // A new sheet does not erase it, and it does not count as a change from the PMO.
    await sheet('Site EP1 renomeado');
    list = await byPmts('search=EP');
    expect(list.get('EP1').executiveProject.status).toBe('HAVE');

    await mark(ep1.id, 'TO_CHECK').expect(200);
    expect(await keys('TO_CHECK')).toEqual(['EP1']);

    // Once past our Pré-Solução, the mark no longer counts in any filter (the list shows "—").
    await mark(ep1.id, 'HAVE').expect(200);
    await admin
      .post('/pmo/imports')
      .send({ fileName: 'painel-ep2.xlsm', rows: [row('EP1', { wrSent: true })] })
      .expect(200);
    expect((await byPmts('search=EP1')).get('EP1').nextStep).toBe('SOLUTION_CLIENT');
    for (const status of ['HAVE', 'MISSING', 'TO_CHECK']) expect(await keys(status)).toEqual([]);
  });

  it('Visão geral: the sheet by "Mega projeto" and the projects of Rollup, read by the PMO too', async () => {
    const admin = http(ctx.app, ctx.admin);
    await admin
      .post('/pmo/imports')
      .send({
        fileName: 'painel-visao.xlsm',
        rows: [
          row('OV1', { megaProject: 'Capacidade 5G', metaMonth: '2027-01' }),
          row('OV2', { megaProject: 'CAPACIDADE  5G', metaMonth: '2027-02' }),
          row('OV3', {
            megaProject: 'Concessão',
            stage: '18.PO',
            wrSent: true,
            wrApproved: true,
            ppiDone: true,
          }),
          row('OV4', { metaMonth: null }),
          // Out of the Painel's cut: counted nowhere on the Visão geral, not even on the card.
          row('OV5', { megaProject: 'Capacidade 5G', inPanel: false }),
        ],
      })
      .expect(200);
    const list = await byPmts('search=OV&cut=all');
    await admin
      .patch(`/pmo/sites/${list.get('OV2').id}/executive-project`)
      .send({ status: 'HAVE' })
      .expect(200);
    await admin
      .post('/pmo/pull')
      .send({
        projectId: project.id,
        ids: [list.get('OV1').id, list.get('OV3').id, list.get('OV5').id],
      })
      .expect(200);
    // A PMTS in a project that was deactivated is not "in Rollup" any more.
    const old = await createProject(ctx);
    await admin
      .post('/pmo/pull')
      .send({ projectId: old.id, ids: [list.get('OV4').id] })
      .expect(200);
    await admin.patch(`/projects/${old.id}`).send({ active: false }).expect(200);

    const pmo = http(ctx.app, (await userSession(ctx, UserRole.PMO)).session);
    const sheet = (await pmo.get('/pmo/overview').expect(200)).body;
    expect(sheet.by).toBe('megaProject');
    expect(sheet.totals).toMatchObject({
      total: 4,
      solution: { TO_CHECK: 2, MISSING: 0, HAVE: 1 },
      inRollup: 2,
    });
    expect(sheet.totals.steps).toMatchObject({ SOLUTION: 3, DONE: 1 });
    // "Capacidade 5G" written two ways is one project; the PMTS without one come last.
    expect(sheet.groups.map((g: any) => [g.label, g.total])).toEqual([
      ['Capacidade 5G', 2],
      ['Concessão', 1],
      [null, 1],
    ]);
    expect(sheet.groups[0].solutionByMonth).toEqual([
      { month: '2027-01', TO_CHECK: 1, MISSING: 0, HAVE: 0 },
      { month: '2027-02', TO_CHECK: 0, MISSING: 0, HAVE: 1 },
    ]);
    expect(sheet.solutionByMonth.at(-1)).toEqual({
      month: null,
      TO_CHECK: 1,
      MISSING: 0,
      HAVE: 0,
    });
    const byType = (await pmo.get('/pmo/overview?by=pmtsType').expect(200)).body;
    expect(byType.groups.map((g: any) => g.label)).toEqual(['FOOT PRINT']);
    await pmo.get('/pmo/overview?by=senha').expect(400);

    const projects = (await pmo.get('/projects/overview').expect(200)).body;
    expect(projects.items.some((p: any) => p.id === old.id)).toBe(false);
    const mine = projects.items.find((p: any) => p.id === project.id);
    expect(mine.stages.reduce((t: number, s: any) => t + s.total, 0)).toBe(mine.siteCount);
    expect(mine.stages[0]).toMatchObject({ key: 'DEMAND', label: 'Demanda recebida' });
    expect(mine.pmo).toEqual({
      linked: 2,
      solution: { TO_CHECK: 1, MISSING: 0, HAVE: 0 },
      withClient: 0,
    });
    expect(mine.tasks).toEqual({
      open: expect.any(Number),
      overdue: expect.any(Number),
      review: expect.any(Number),
      unassigned: expect.any(Number),
    });
    expect(allKeys(projects).has('priceCents')).toBe(false);
  });

  it('status interno: the card of the compared project wins; without it, the most advanced of any project', async () => {
    const admin = http(ctx.app, ctx.admin);
    await admin
      .post('/pmo/imports')
      .send({ fileName: 'quadro.xlsm', rows: [row('BRD1'), row('BRD2')] })
      .expect(200);
    const [ahead, behind, without] = [
      await createProject(ctx),
      await createProject(ctx),
      await createProject(ctx),
    ];
    const ids = (await byPmts('search=BRD')).values();
    const pmoIds = [...ids].map((i) => i.id as string);
    for (const pr of [ahead, behind])
      await admin.post('/pmo/pull').send({ projectId: pr.id, ids: pmoIds }).expect(200);
    await ctx.ds.query(
      `UPDATE activities a SET state = 'SENT_TO_CLIENT' FROM sites s, deliverable_types dt
        WHERE s.id = a.site_id AND dt.id = a.deliverable_type_id
          AND s.project_id = $1 AND s.client_code = 'BRD1' AND dt.code = 'PRE-SOLUCAO'`,
      [ahead.id],
    );
    const [behindCard]: { state: string }[] = await ctx.ds.query(
      `SELECT a.state FROM activities a JOIN sites s ON s.id = a.site_id
         JOIN deliverable_types dt ON dt.id = a.deliverable_type_id
        WHERE s.project_id = $1 AND s.client_code = 'BRD1' AND dt.code = 'PRE-SOLUCAO'`,
      [behind.id],
    );
    const behindStatus = behindCard.state === 'BLOCKED' ? 'TO_RELEASE' : behindCard.state;

    // No project chosen: the most advanced card, from any project.
    expect((await byPmts('search=BRD1')).get('BRD1').internal.wr).toBe('CLIENT');
    // Several PMTS at once, separated by ";" (any of them), also for "select all".
    const several = encodeURIComponent('BRD1; brd2 ;');
    expect([...(await byPmts(`search=${several}`)).keys()].sort()).toEqual(['BRD1', 'BRD2']);
    const picked = await admin
      .get(`/pmo/sites/ids?projectId=${without.id}&search=${several}`)
      .expect(200);
    expect(picked.body).toHaveLength(2);
    // Compared with the project behind: its own card.
    expect((await byPmts(`search=BRD1&projectId=${behind.id}`)).get('BRD1').internal.wr).toBe(
      behindStatus,
    );
    // Compared with a project where it is not a site: the other projects still tell.
    expect((await byPmts(`search=BRD1&projectId=${without.id}`)).get('BRD1').internal.wr).toBe(
      'CLIENT',
    );

    // Filtered by the status interno: the count matches the rows.
    const sent = await admin.get(`/pmo/sites?search=BRD&boardWr=CLIENT`).expect(200);
    expect(sent.body).toMatchObject({
      total: 1,
      items: [expect.objectContaining({ pmts: 'BRD1' })],
    });
    const notThere = await admin
      .get(`/pmo/sites?search=BRD&boardWr=CLIENT&projectId=${behind.id}`)
      .expect(200);
    expect(notThere.body).toMatchObject({ total: 0, items: [] });
    const all = await admin.get('/pmo/sites?search=BRD').expect(200);
    expect(all.body.total).toBe(2);
  });

  it('"Fazer?": internal control with the reason, its history and e-mails attached; the admin writes, the PMO reads', async () => {
    const admin = http(ctx.app, ctx.admin);
    const pmo = http(ctx.app, (await userSession(ctx, UserRole.PMO)).session);
    await admin
      .post('/pmo/imports')
      .send({ fileName: 'fazer.xlsm', rows: [row('WK1'), row('WK2')] })
      .expect(200);
    const listed = await byPmts('search=WK');
    const wk1 = listed.get('WK1');
    // Everything starts as "Fazer".
    expect(wk1.work).toEqual({ decision: 'DO', at: null, by: null, notes: 0 });

    // "Não fazer" needs the reason; the PMO account only reads.
    const noReason = await admin.patch(`/pmo/sites/${wk1.id}/work`).send({ decision: 'SKIP' });
    expect(noReason.status).toBe(400);
    await pmo.patch(`/pmo/sites/${wk1.id}/work`).send({ decision: 'SKIP', text: 'x' }).expect(403);
    const pmoUpload = await uploadSmall(
      ctx,
      (await userSession(ctx, UserRole.PMO)).session,
      { purpose: 'PMO_NOTE' },
      'x.eml',
      Buffer.from('x'),
    );
    expect(pmoUpload.status).toBe(403);
    const exe = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'PMO_NOTE' },
      'x.exe',
      Buffer.from('x'),
    );
    expect(exe.body.errorCode).toBe('FILE_TYPE_NOT_ALLOWED');

    const email = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'PMO_NOTE' },
      'pedido-cliente.eml',
      Buffer.from('From: cliente@example.com\r\nSubject: Cancelar\r\n\r\nNao fazer.'),
    );
    expect(email.status).toBe(200);
    const skipped = await admin
      .patch(`/pmo/sites/${wk1.id}/work`)
      .send({
        decision: 'SKIP',
        text: 'Cliente cancelou o site',
        saidBy: 'João (cliente)',
        saidOn: '2026-12-10',
        fileIds: [email.body.id],
      })
      .expect(200);
    expect(skipped.body.work).toMatchObject({ decision: 'SKIP', notes: 1, by: expect.any(String) });
    const again = await admin
      .patch(`/pmo/sites/${wk1.id}/work`)
      .send({ decision: 'SKIP', text: 'de novo' });
    expect(again.body.errorCode).toBe('PMO_WORK_UNCHANGED');

    // A file goes with one note only.
    const reused = await admin
      .post(`/pmo/sites/${wk1.id}/work-notes`)
      .send({ text: 'outra', fileIds: [email.body.id] });
    expect(reused.body.errorCode).toBe('PMO_NOTE_ATTACHMENT_INVALID');
    const empty = await admin.post(`/pmo/sites/${wk1.id}/work-notes`).send({ text: '  ' });
    expect(empty.body.errorCode).toBe('PMO_NOTE_EMPTY');
    // A day the calendar does not have is a 400, not a database error.
    await admin
      .post(`/pmo/sites/${wk1.id}/work-notes`)
      .send({ text: 'data errada', saidOn: '2026-02-31' })
      .expect(400);
    await admin
      .post(`/pmo/sites/${wk1.id}/work-notes`)
      .send({ text: 'Cliente confirmou por e-mail', saidOn: '2026-12-12' })
      .expect(201);

    // The filter and the list.
    const skips = await byPmts('search=WK&work=SKIP');
    expect([...skips.keys()]).toEqual(['WK1']);
    expect(skips.get('WK1').work.notes).toBe(2);
    expect([...(await byPmts('search=WK&work=DO')).keys()]).toEqual(['WK2']);

    // The history, newest first: who said it, when, who registered it and the e-mail.
    const notes = (await pmo.get(`/pmo/sites/${wk1.id}/work-notes`).expect(200)).body.items;
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatchObject({
      kind: 'NOTE',
      text: 'Cliente confirmou por e-mail',
      files: [],
    });
    expect(notes[1]).toMatchObject({
      kind: 'SKIP',
      text: 'Cliente cancelou o site',
      saidBy: 'João (cliente)',
      saidOn: '2026-12-10',
      by: expect.any(String),
      files: [{ id: email.body.id, name: 'pedido-cliente.eml', sizeBytes: expect.any(Number) }],
    });
    // The PMO downloads it; an executor never does.
    await pmo.get(`/files/${email.body.id}/download`).expect(200);
    const partner = await createPartner(ctx);
    const executor = await userSession(ctx, UserRole.PARTNER, partner.id);
    await http(ctx.app, executor.session).get(`/files/${email.body.id}/download`).expect(404);
    await http(ctx.app, executor.session).get(`/pmo/sites/${wk1.id}/work-notes`).expect(403);

    // Back to "Fazer": kept in the history too.
    const back = await admin
      .patch(`/pmo/sites/${wk1.id}/work`)
      .send({ decision: 'DO' })
      .expect(200);
    expect(back.body.work).toMatchObject({ decision: 'DO', notes: 3 });
    // A new import does not touch it (ours, not the sheet's).
    await admin
      .patch(`/pmo/sites/${wk1.id}/work`)
      .send({ decision: 'SKIP', text: 'Cancelado de vez' })
      .expect(200);
    await admin
      .post('/pmo/imports')
      .send({
        fileName: 'fazer-2.xlsm',
        rows: [row('WK1', { stage: '11.WR APROVAÇÃO' }), row('WK2')],
      })
      .expect(200);
    expect((await byPmts('search=WK1')).get('WK1').work.decision).toBe('SKIP');
  });
});
