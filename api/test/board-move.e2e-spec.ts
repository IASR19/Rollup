import { UserRole } from '../src/common/types/cls-user';
import { MailService } from '../src/modules/mail/mail.service';
import {
  ADMIN,
  createPartner,
  createProject,
  http,
  setupApp,
  teardown,
  TestContext,
  userSession,
} from './helpers';

interface Card {
  id: string;
  state: string;
  moves: string[];
  site: { siteCode: string };
  deliverable: { name: string };
}

describe('Admin moves a card on the board in the executor place (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('jumps columns, records each step and e-mails the executor once, naming the admin', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [
        { line: 2, clientCode: 'MV-1', siteCode: 'MV001', uf: 'SP' },
        { line: 3, clientCode: 'MV-2', siteCode: 'MV002', uf: 'SP' },
      ],
    });
    const board = async () =>
      (await admin.get(`/activities?projectId=${project.id}`).expect(200)).body.items as Card[];
    const cards = await board();
    const site1 = cards.filter((c) => c.site.siteCode === 'MV001');
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: site1.map((c) => c.id), partnerId: partner.id })
      .expect(200);

    const first = (await board()).find((c) => c.id === site1[0].id)!;
    expect(first.state).toBe('TODO');
    expect(first.moves).toEqual([
      'ON_HOLD',
      'IN_PROGRESS',
      'DELIVERED',
      'IN_REVIEW',
      'APPROVED',
      'SENT_TO_CLIENT',
      'CLIENT_APPROVED',
    ]);

    // A fazer → Aprovado: no file, no input package, no AI pre-review.
    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    const moved = await admin
      .post(`/activities/${first.id}/move`)
      .send({ to: 'APPROVED', expectedState: 'TODO' })
      .expect(200);
    expect(moved.body).toMatchObject({ state: 'APPROVED', actualDate: expect.any(String) });
    const events: { action: string; to_state: string; data: { source?: string } | null }[] =
      await ctx.ds.query(
        `SELECT action, to_state, data FROM activity_events
          WHERE activity_id = $1 AND kind = 'STATE' AND data->>'source' = 'ADMIN_MOVE'`,
        [first.id],
      );
    // Same transaction, same timestamp: compared as a set.
    expect(events.map((e) => [e.action, e.to_state, e.data?.source]).sort()).toEqual([
      ['APPROVE', 'APPROVED', 'ADMIN_MOVE'],
      ['DELIVER', 'DELIVERED', 'ADMIN_MOVE'],
      ['START', 'IN_PROGRESS', 'ADMIN_MOVE'],
    ]);
    const reviews = await ctx.ds.query(`SELECT outcome FROM reviews WHERE activity_id = $1`, [
      first.id,
    ]);
    expect(reviews).toEqual([{ outcome: 'APPROVED' }]);

    // One e-mail to the executor: from where to where, and who moved it.
    const sent = mail.mock.calls.map(([m]) => m).filter((m) => m.to === p.email);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe('Rollup — Tarefa movida para "Aprovado"');
    expect(sent[0].text).toContain(
      `${ADMIN.name}, da equipe Rollup, moveu esta tarefa de "A fazer" para "Aprovado".`,
    );
    expect(sent[0].text).toContain(`/parceiro/atividades/${first.id}`);
    // Nobody is asked to review a delivery the admin made himself.
    const toAdmins = await ctx.ds.query(
      `SELECT 1 FROM notifications WHERE kind = 'DELIVERED' AND link = $1`,
      [`/admin/atividades/${first.id}`],
    );
    expect(toAdmins).toHaveLength(0);
    mail.mockRestore();

    // The history shows the move, in order (newest first).
    const detail = await http(ctx.app, p.session).get(`/activities/${first.id}`).expect(200);
    expect(
      (detail.body.history as { action: string; data: { source?: string } | null }[])
        .filter((h) => h.data?.source === 'ADMIN_MOVE')
        .map((h) => h.action),
    ).toEqual(['APPROVE', 'DELIVER', 'START']);

    // Someone acted meanwhile → 409; backwards is not a move.
    await admin
      .post(`/activities/${first.id}/move`)
      .send({ to: 'SENT_TO_CLIENT', expectedState: 'TODO' })
      .expect(409);
    await admin
      .post(`/activities/${first.id}/move`)
      .send({ to: 'IN_PROGRESS', expectedState: 'APPROVED' })
      .expect(400);
  });

  it('without an executor only releases; executors and the PMO cannot move', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'MV-9', siteCode: 'MV009', uf: 'SP' }],
    });
    const cards = (await admin.get(`/activities?projectId=${project.id}`).expect(200)).body
      .items as Card[];
    const blocked = cards.find((c) => c.state === 'BLOCKED')!;
    expect(blocked.moves).toEqual(['TODO']);

    const refused = await admin
      .post(`/activities/${blocked.id}/move`)
      .send({ to: 'IN_PROGRESS', expectedState: 'BLOCKED' })
      .expect(400);
    expect(refused.body.message).toBe('Atribua um executor antes de mover esta tarefa.');

    const released = await admin
      .post(`/activities/${blocked.id}/move`)
      .send({ to: 'TODO', expectedState: 'BLOCKED' })
      .expect(200);
    expect(released.body).toMatchObject({ state: 'TODO', deliveryReleased: true });

    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [blocked.id], partnerId: partner.id })
      .expect(200);
    const mine = (await http(ctx.app, p.session).get('/activities/mine').expect(200)).body
      .items as Card[];
    expect(mine.every((c) => c.moves.length === 0)).toBe(true);
    await http(ctx.app, p.session)
      .post(`/activities/${blocked.id}/move`)
      .send({ to: 'IN_PROGRESS', expectedState: 'TODO' })
      .expect(403);
    const pmo = await userSession(ctx, UserRole.PMO);
    await http(ctx.app, pmo.session)
      .post(`/activities/${blocked.id}/move`)
      .send({ to: 'IN_PROGRESS', expectedState: 'TODO' })
      .expect(403);
  });
});
