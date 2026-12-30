import { UserRole } from '../src/common/types/cls-user';
import { MailService } from '../src/modules/mail/mail.service';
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

type Session = Awaited<ReturnType<typeof userSession>>['session'];

/** Discussion of a task and the note left on a delivery (decision I138). */
describe('Task comments and delivery note (e2e)', () => {
  let ctx: TestContext;
  let first: string;
  let second: string;
  let otherSite: string;
  let a: Session;
  let b: Session;
  let pmo: Session;
  let otherAdmin: Session;
  let partnerA: string;

  beforeAll(async () => {
    ctx = await setupApp();
    const admin = http(ctx.app, ctx.admin);
    const project = await createProject(ctx, { confidential: true, clientName: 'Aurora' });
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [
        { line: 2, clientCode: 'CMT-1', siteCode: 'CM001', uf: 'SP' },
        { line: 3, clientCode: 'CMT-2', siteCode: 'CM002', uf: 'SP' },
      ],
    });
    const pa = await createPartner(ctx, 'Empresa A');
    const pb = await createPartner(ctx, 'Empresa B');
    partnerA = pa.name;
    a = (await userSession(ctx, UserRole.PARTNER, pa.id)).session;
    b = (await userSession(ctx, UserRole.PARTNER, pb.id)).session;
    pmo = (await userSession(ctx, UserRole.PMO)).session;
    otherAdmin = (await userSession(ctx, UserRole.ADMIN)).session;
    const board = async (step: number) =>
      (
        await admin.get(
          `/activities?projectId=${project.id}&projectDeliverableId=${project.pipeline[step].id}`,
        )
      ).body.items as { id: string; site: { siteCode: string } }[];
    const firsts = await board(0);
    first = firsts.find((c) => c.site.siteCode === 'CM001')!.id;
    otherSite = firsts.find((c) => c.site.siteCode === 'CM002')!.id;
    second = (await board(1)).find((c) => c.site.siteCode === 'CM001')!.id;
    await admin.patch(`/activities/${first}`).send({ partnerId: pa.id }).expect(200);
    await admin.patch(`/activities/${second}`).send({ partnerId: pb.id }).expect(200);
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  const say = (s: Session, id: string, text: unknown) =>
    http(ctx.app, s).post(`/activities/${id}/comments`).send({ text });
  const read = async (s: Session, id: string) => {
    const res = await http(ctx.app, s).get(`/activities/${id}/comments`);
    expect(res.status).toBe(200);
    return res.body.items as {
      kind: string;
      text: string;
      author: string;
      company: string | null;
      mine: boolean;
      step: { id: string };
    }[];
  };
  const texts = async (s: Session, id: string) => (await read(s, id)).map((c) => c.text);
  const bell = async (s: Session) =>
    (
      (await http(ctx.app, s).get('/notifications')).body.items as {
        kind: string;
        body: string;
        link: string;
      }[]
    ).filter((n) => n.kind === 'COMMENT');

  it('executor and admins talk; the other side is told in the bell, never by e-mail', async () => {
    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    mail.mockClear();
    await say(a, first, '  Qual a altura da torre?  ').expect(201);
    await say(ctx.admin, first, 'A Aurora confirmou 40 m.').expect(201);

    expect(await bell(otherAdmin)).toEqual([
      expect.objectContaining({
        body: 'Empresa A: Qual a altura da torre?',
        link: `/admin/atividades/${first}`,
      }),
    ]);
    const [notice] = await bell(a);
    expect(notice.link).toBe(`/parceiro/atividades/${first}`);
    expect(notice.body).not.toContain('Aurora');
    expect(mail).not.toHaveBeenCalled();

    // Every admin and the PMO read it all; the executor sees neither names nor the client.
    expect(await texts(otherAdmin, first)).toEqual([
      'Qual a altura da torre?',
      'A Aurora confirmou 40 m.',
    ]);
    expect(await texts(pmo, first)).toHaveLength(2);
    const mine = await read(a, first);
    expect(mine[0]).toMatchObject({ mine: true, author: 'Usuário PARTNER', company: partnerA });
    expect(mine[1]).toMatchObject({ mine: false, author: 'Equipe Rollup', company: null });
    expect(mine[1].text).not.toContain('Aurora');
  });

  it('what is said on a step reaches the next ones, not the earlier ones nor other sites', async () => {
    await say(b, second, 'Comecei o PPI.').expect(201);
    const later = await read(b, second);
    expect(later.map((c) => c.step.id)).toEqual([first, first, second]);
    expect(later[0]).toMatchObject({ author: 'Empresa A', mine: false });
    expect(await texts(a, first)).not.toContain('Comecei o PPI.');
    expect(await texts(ctx.admin, otherSite)).toEqual([]);
  });

  it('only who works on the task comments', async () => {
    await say(b, first, 'intruso').expect(404);
    await http(ctx.app, b).get(`/activities/${first}/comments`).expect(404);
    await say(pmo, first, 'pmo').expect(403);
    await say(a, first, '   ').expect(400);
    await say(a, first, 'x'.repeat(2001)).expect(400);
    await say(a, first, undefined).expect(400);
  });

  it('the note of a delivery goes to the discussion, the history and the notice', async () => {
    const admin = http(ctx.app, ctx.admin);
    const move = (body: object) =>
      http(ctx.app, a).post(`/activities/${first}/transitions`).send(body);
    await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId: (await admin.get(`/activities/${first}`)).body.site.id },
      'pacote.pdf',
      Buffer.from('pacote'),
    );
    await move({ action: 'START', expectedState: 'TODO', note: 'ignorada' }).expect(200);
    await uploadSmall(
      ctx,
      a,
      { purpose: 'SUBMISSION', activityId: first },
      'v1.pdf',
      Buffer.from('v1'),
    );
    await move({
      action: 'DELIVER',
      expectedState: 'IN_PROGRESS',
      note: 'Planta ajustada.',
    }).expect(200);

    const last = (await read(ctx.admin, first)).at(-1);
    expect(last).toMatchObject({ kind: 'DELIVERY', text: 'Planta ajustada.', company: partnerA });
    expect(await texts(b, second)).toContain('Planta ajustada.');
    expect(await texts(ctx.admin, first)).not.toContain('ignorada');
    const { history } = (await admin.get(`/activities/${first}`)).body;
    expect(history.find((e: any) => e.action === 'DELIVER').data).toEqual({
      note: 'Planta ajustada.',
    });
    const notices = (await http(ctx.app, otherAdmin).get('/notifications')).body.items as any[];
    expect(notices.find((n) => n.kind === 'DELIVERED').body).toContain(
      'Observação: Planta ajustada.',
    );
  });

  it('a delivery without a note adds nothing to the discussion', async () => {
    const before = (await read(a, first)).length;
    const move = (body: object) =>
      http(ctx.app, a).post(`/activities/${first}/transitions`).send(body);
    await move({ action: 'RECALL', expectedState: 'DELIVERED' }).expect(200);
    await move({ action: 'DELIVER', expectedState: 'IN_PROGRESS', note: '  ' }).expect(200);
    expect(await read(a, first)).toHaveLength(before);
  });

  it('confidential: what the team writes never shows the client to the executor, anywhere', async () => {
    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    mail.mockClear();
    const admin = http(ctx.app, ctx.admin);
    const move = (s: Session, body: object) =>
      http(ctx.app, s).post(`/activities/${first}/transitions`).send(body).expect(200);
    // The admin delivers in the executor's place, then rejects: both texts name the client.
    await move(a, { action: 'RECALL', expectedState: 'DELIVERED' });
    await move(ctx.admin, {
      action: 'DELIVER',
      expectedState: 'IN_PROGRESS',
      note: 'Combinado com a Aurora.',
    });
    const projectId = (await admin.get(`/activities/${first}`)).body.project.id as string;
    const project = (await admin.get(`/projects/${projectId}`)).body;
    await move(ctx.admin, {
      action: 'REJECT',
      expectedState: 'DELIVERED',
      rejectionCategoryId: project.rejectionCategories[0].id,
      reason: 'A Aurora pediu outra cota.',
    });

    const seen = (await http(ctx.app, a).get(`/activities/${first}`)).body;
    const rejected = seen.history.find((e: any) => e.action === 'REJECT');
    expect(rejected.reason).toContain('pediu outra cota.');
    expect(seen.reviews[0].reason).toContain('pediu outra cota.');
    expect(JSON.stringify(seen.pipeline)).toContain('pediu outra cota.');
    expect(JSON.stringify(seen)).not.toContain('Aurora');
    expect(JSON.stringify((await http(ctx.app, a).get('/notifications')).body)).not.toContain(
      'Aurora',
    );
    const rework = mail.mock.calls.map(([m]) => m).filter((m) => m.text.includes('outra cota'));
    expect(rework).toHaveLength(1);
    expect(rework[0].text).not.toContain('Aurora');
    // The team still reads what was written.
    const full = (await admin.get(`/activities/${first}`)).body;
    expect(full.history.find((e: any) => e.action === 'REJECT').reason).toBe(
      'A Aurora pediu outra cota.',
    );
    expect(await texts(ctx.admin, first)).toContain('Combinado com a Aurora.');
  });
});
