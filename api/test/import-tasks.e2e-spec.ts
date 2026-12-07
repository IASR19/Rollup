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

describe('Site import with task columns (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('creates sites and their tasks with executor, situation and planned date in one sheet', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    const [step1, step2] = project.pipeline;
    const ana = await createPartner(ctx, 'Ana Planilha');
    const session = await userSession(ctx, UserRole.PARTNER, ana.id);

    const rows = [
      {
        line: 2,
        clientCode: 'IMP-1',
        siteCode: 'IMP001',
        uf: 'SP',
        tasks: [
          { step: step1.id, situation: 'Já concluída' },
          { step: step2.id, executor: 'ana planilha', plannedDate: '20/03/2027' },
        ],
      },
      {
        line: 3,
        clientCode: 'IMP-2',
        siteCode: 'IMP002',
        uf: 'RJ',
        tasks: [{ step: step1.id, executor: 'Ninguém Cadastrado' }],
      },
    ];
    const check = await admin
      .post('/sites/import/validate')
      .send({ projectId: project.id, rows })
      .expect(200);
    expect(check.body.summary).toMatchObject({ create: 1, invalid: 1 });
    const bad = (check.body.rows as any[]).find((r) => r.line === 3);
    expect(bad.errors[0].message).toContain('não encontrado');

    const done = await admin
      .post('/sites/import/commit')
      .send({ projectId: project.id, rows, skipInvalid: true })
      .expect(200);
    expect(done.body.summary).toMatchObject({ created: 1, tasks: 2 });

    const tasks = await ctx.ds.query(
      `SELECT a.project_deliverable_id, a.state, a.partner_id, to_char(a.planned_date, 'YYYY-MM-DD') AS planned
         FROM activities a JOIN sites s ON s.id = a.site_id
        WHERE s.client_code = 'IMP-1' AND s.project_id = $1`,
      [project.id],
    );
    const t1 = tasks.find((t: any) => t.project_deliverable_id === step1.id);
    const t2 = tasks.find((t: any) => t.project_deliverable_id === step2.id);
    expect(t1).toMatchObject({ state: 'PRE_COMPLETED', partner_id: null });
    // The previous step was done before Rollup: this one is released right away.
    expect(t2).toMatchObject({ state: 'TODO', partner_id: ana.id, planned: '2027-03-20' });
    const bell = await http(ctx.app, session.session).get('/notifications').expect(200);
    expect(bell.body.unread).toBeGreaterThan(0);

    // Re-import: same sheet changes nothing; a different executor is an update of that task.
    const again = await admin
      .post('/sites/import/validate')
      .send({ projectId: project.id, rows: [rows[0]] })
      .expect(200);
    expect(again.body.summary).toMatchObject({ unchanged: 1, tasks: 0 });
    const bruno = await createPartner(ctx, 'Bruno Planilha');
    const swap = await admin
      .post('/sites/import/validate')
      .send({
        projectId: project.id,
        rows: [{ ...rows[0], tasks: [{ step: step2.id, executor: 'Bruno Planilha' }] }],
      })
      .expect(200);
    expect(swap.body.rows[0]).toMatchObject({
      action: 'UPDATE',
      changes: [`${step2.name}: executor`],
    });

    // A step out of the flow does not take an executor.
    const refused = await admin
      .post('/sites/import/validate')
      .send({
        projectId: project.id,
        rows: [{ ...rows[0], tasks: [{ step: step1.id, executor: bruno.name }] }],
      })
      .expect(200);
    expect(refused.body.rows[0].action).toBe('INVALID');
  });
});
