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
  actions: string[];
  awaitsClient: boolean;
  dueDate: string | null;
  plannedDate: string | null;
  deliverable: { name: string };
  partner: { id: string } | null;
  nextSteps: { id: string; name: string; partner: { id: string } | null }[];
}

describe('On hold, waiting for the client and the client approval e-mails (e2e)', () => {
  let ctx: TestContext;
  let line = 0;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  /** One site (package ready) with Pré-Solução and PPI, each with the given executor (or none). */
  async function scenario(opts: {
    trigger: 'INTERNAL_APPROVAL' | 'CLIENT_APPROVAL';
    first?: string;
    second?: string;
  }) {
    const project = await createProject(ctx, { dependencyTrigger: opts.trigger });
    const admin = http(ctx.app, ctx.admin);
    const code = `OH${++line}`;
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: code, siteCode: code, uf: 'SP' }],
    });
    const siteIds = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds, action: 'PACKAGE_READY' })
      .expect(200);
    const cards = async () => {
      const items = (await admin.get(`/activities?projectId=${project.id}`).expect(200)).body
        .items as Card[];
      const of = (name: string) => items.find((c) => c.deliverable.name === name)!;
      return [of(project.pipeline[0].name), of(project.pipeline[1].name)];
    };
    const [first, second] = await cards();
    for (const [card, partnerId] of [
      [first, opts.first],
      [second, opts.second],
    ] as const)
      if (partnerId)
        await admin
          .post('/activities/assign')
          .send({ projectId: project.id, activityIds: [card.id], partnerId })
          .expect(200);
    const move = (id: string, expectedState: string, to: string, extra: object = {}) =>
      admin.post(`/activities/${id}/move`).send({ to, expectedState, ...extra });
    return { project, admin, code, siteIds, cards, move, first: first.id, second: second.id };
  }

  async function executor() {
    const partner = await createPartner(ctx);
    const user = await userSession(ctx, UserRole.PARTNER, partner.id);
    return { partnerId: partner.id, email: user.email, me: http(ctx.app, user.session) };
  }

  /** Every e-mail sent while `run` runs. */
  async function mails(run: () => Promise<unknown>) {
    const spy = jest.spyOn(ctx.app.get(MailService), 'send');
    try {
      await run();
      return spy.mock.calls.map(([m]) => m);
    } finally {
      spy.mockRestore();
    }
  }

  it('A fazer ⇄ On hold: no start, no deadline, and the clock starts over', async () => {
    const a = await executor();
    const s = await scenario({ trigger: 'INTERNAL_APPROVAL', first: a.partnerId });
    let [first] = await s.cards();
    expect(first).toMatchObject({ state: 'TODO', dueDate: expect.any(String) });
    expect(first.moves[0]).toBe('ON_HOLD');
    const due = first.dueDate;

    const sent = await mails(() => s.move(s.first, 'TODO', 'ON_HOLD').expect(200));
    expect(sent.map((m) => [m.to, m.subject])).toEqual([
      [a.email, 'Rollup — Tarefa movida para "On hold"'],
    ]);
    [first] = await s.cards();
    expect(first).toMatchObject({ state: 'ON_HOLD', dueDate: null, plannedDate: null });

    // The executor sees it among the open tasks, but cannot start it.
    const mine = (await a.me.get('/activities/mine?open=true').expect(200)).body.items as Card[];
    expect(mine.find((c) => c.id === s.first)).toMatchObject({ state: 'ON_HOLD', actions: [] });
    await a.me
      .post(`/activities/${s.first}/transitions`)
      .send({ action: 'START', expectedState: 'ON_HOLD' })
      .expect(400);

    // Any sync of the site (here: the package again) leaves it on hold.
    await s.admin
      .post('/sites/bulk')
      .send({ projectId: s.project.id, siteIds: s.siteIds, action: 'PACKAGE_READY' })
      .expect(200);
    [first] = await s.cards();
    expect(first).toMatchObject({ state: 'ON_HOLD', dueDate: null });

    await s.move(s.first, 'ON_HOLD', 'TODO').expect(200);
    [first] = await s.cards();
    expect(first).toMatchObject({ state: 'TODO', dueDate: due });
    await a.me
      .post(`/activities/${s.first}/transitions`)
      .send({ action: 'START', expectedState: 'TODO' })
      .expect(200);
    // Only A fazer goes to On hold.
    await s.move(s.first, 'IN_PROGRESS', 'ON_HOLD').expect(400);
  });

  it('On hold keeps a date typed by the admin, is never late and jumps to a later column', async () => {
    const a = await executor();
    const s = await scenario({ trigger: 'INTERNAL_APPROVAL', first: a.partnerId });
    await s.admin.patch(`/activities/${s.first}`).send({ plannedDate: '2020-01-02' }).expect(200);
    const late = async () =>
      (
        (await s.admin.get(`/activities?projectId=${s.project.id}&overdue=true`).expect(200)).body
          .items as Card[]
      ).length;
    expect(await late()).toBe(1);
    await s.move(s.first, 'TODO', 'ON_HOLD').expect(200);
    expect((await s.cards())[0].plannedDate).toBe('2020-01-02');
    expect(await late()).toBe(0);
    await s.move(s.first, 'ON_HOLD', 'DELIVERED').expect(200);
    expect((await s.cards())[0].state).toBe('DELIVERED');
  });

  it('waiting for the client: nobody starts early nor releases by hand', async () => {
    const [a, b] = [await executor(), await executor()];
    const s = await scenario({
      trigger: 'CLIENT_APPROVAL',
      first: a.partnerId,
      second: b.partnerId,
    });
    await s.move(s.first, 'TODO', 'SENT_TO_CLIENT').expect(200);
    const [, second] = await s.cards();
    expect(second).toMatchObject({ state: 'BLOCKED', awaitsClient: true, moves: [], actions: [] });

    const why = 'só é liberado(a) depois que o cliente aprovar';
    const early = await b.me
      .post(`/activities/${s.second}/transitions`)
      .send({ action: 'START', expectedState: 'BLOCKED' })
      .expect(400);
    expect(early.body).toMatchObject({ errorCode: 'ACTIVITY_BLOCKED' });
    expect(early.body.message).toContain(why);
    for (const to of ['TODO', 'ON_HOLD', 'IN_PROGRESS', 'DELIVERED'])
      await s.move(s.second, 'BLOCKED', to).expect(400);
    const release = await s.admin.post(`/activities/${s.second}/release`).expect(400);
    expect(release.body.message).toContain(why);
    const bulk = await s.admin
      .post('/sites/bulk')
      .send({
        projectId: s.project.id,
        siteIds: s.siteIds,
        action: 'RELEASE_DELIVERY',
        projectDeliverableId: s.project.pipeline[1].id,
      })
      .expect(200);
    expect(bulk.body).toMatchObject({ updated: 0, skipped: 1 });
    expect((await s.cards())[1].state).toBe('BLOCKED');

    // The client approves: released on its own.
    await s.move(s.first, 'SENT_TO_CLIENT', 'CLIENT_APPROVED').expect(200);
    expect((await s.cards())[1]).toMatchObject({ state: 'TODO', awaitsClient: false });
  });

  it('switching the project to the client approval takes back what was not started', async () => {
    const a = await executor();
    const s = await scenario({ trigger: 'INTERNAL_APPROVAL', first: a.partnerId });
    await s.move(s.first, 'TODO', 'SENT_TO_CLIENT').expect(200);
    await s.move(s.second, 'TODO', 'ON_HOLD').expect(200);
    await s.admin
      .patch(`/projects/${s.project.id}`)
      .send({ dependencyTrigger: 'CLIENT_APPROVAL' })
      .expect(200);
    expect((await s.cards())[1]).toMatchObject({ state: 'BLOCKED', awaitsClient: true });
  });

  it('client approval on the board: e-mails who did it and who does the next step', async () => {
    const [a, b] = [await executor(), await executor()];
    const s = await scenario({
      trigger: 'CLIENT_APPROVAL',
      first: a.partnerId,
      second: b.partnerId,
    });
    await s.move(s.first, 'TODO', 'SENT_TO_CLIENT').expect(200);
    const sent = await mails(() =>
      s.move(s.first, 'SENT_TO_CLIENT', 'CLIENT_APPROVED').expect(200),
    );
    expect(sent.map((m) => m.to).sort()).toEqual([a.email, b.email].sort());
    const [first, second] = s.project.pipeline;
    const toA = sent.find((m) => m.to === a.email)!;
    expect(toA.subject).toBe(`Rollup — Aprovado pelo cliente: ${s.code} · ${first.name}`);
    expect(toA.text).toContain(`${ADMIN.name}, da equipe Rollup, moveu esta tarefa`);
    const toB = sent.find((m) => m.to === b.email)!;
    expect(toB.subject).toBe(`Rollup — A próxima etapa é sua: ${s.code} · ${second.name}`);
    expect(toB.text).toContain(`O cliente aprovou ${s.code} · ${first.name}.`);
    expect(toB.text).toContain('está liberada, em A fazer (prazo ');
    expect(toB.text).toContain(`/parceiro/atividades/${s.second}`);
  });

  it('client approval by the button: one e-mail when the same executor does both', async () => {
    const a = await executor();
    const s = await scenario({
      trigger: 'INTERNAL_APPROVAL',
      first: a.partnerId,
      second: a.partnerId,
    });
    await s.move(s.first, 'TODO', 'SENT_TO_CLIENT').expect(200);
    await s.move(s.second, 'TODO', 'ON_HOLD').expect(200);
    const sent = await mails(() =>
      s.admin
        .post(`/activities/${s.first}/transitions`)
        .send({ action: 'CLIENT_APPROVE', expectedState: 'SENT_TO_CLIENT' })
        .expect(200),
    );
    expect(sent.map((m) => m.to)).toEqual([a.email]);
    expect(sent[0].text).toContain('A próxima etapa deste site também é sua');
    expect(sent[0].text).toContain('está em On hold');
  });

  it('next step with no executor: the admin sees it, assigns on approval and the person is told once', async () => {
    const [a, b] = [await executor(), await executor()];
    const s = await scenario({ trigger: 'CLIENT_APPROVAL', first: a.partnerId });
    await s.move(s.first, 'TODO', 'SENT_TO_CLIENT').expect(200);
    const [first] = await s.cards();
    expect(first.nextSteps).toEqual([
      { id: s.second, name: s.project.pipeline[1].name, partner: null },
    ]);
    // Choosing who does the next step is the admin's: the executor gets no such field.
    const own = (await a.me.get(`/activities/${s.first}`).expect(200)).body as Card;
    expect(own.nextSteps).toEqual([]);

    // An inactive executor cancels everything: the approval is not recorded either (here sent the
    // way older clients do, a single nextPartnerId).
    const gone = await executor();
    await ctx.ds.query(`UPDATE partners SET active = false WHERE id = $1`, [gone.partnerId]);
    await s
      .move(s.first, 'SENT_TO_CLIENT', 'CLIENT_APPROVED', { nextPartnerId: gone.partnerId })
      .expect(400);
    expect((await s.cards())[0].state).toBe('SENT_TO_CLIENT');

    const sent = await mails(() =>
      s
        .move(s.first, 'SENT_TO_CLIENT', 'CLIENT_APPROVED', {
          nextPartners: [{ activityId: s.second, partnerId: b.partnerId }],
        })
        .expect(200),
    );
    expect(sent.map((m) => m.to).sort()).toEqual([a.email, b.email].sort());
    expect((await s.cards())[1]).toMatchObject({ state: 'TODO', partner: { id: b.partnerId } });
  });

  it('internal approval: gives the next step to who was chosen, unless someone already has it', async () => {
    const [a, b, c] = [await executor(), await executor(), await executor()];
    const s = await scenario({ trigger: 'INTERNAL_APPROVAL', first: a.partnerId });
    await s.move(s.first, 'TODO', 'IN_REVIEW').expect(200);
    const sent = await mails(() =>
      s
        .move(s.first, 'IN_REVIEW', 'APPROVED', {
          nextPartners: [{ activityId: s.second, partnerId: b.partnerId }],
        })
        .expect(200),
    );
    expect(sent.map((m) => m.to).sort()).toEqual([a.email, b.email].sort());
    expect((await s.cards())[1]).toMatchObject({ state: 'TODO', partner: { id: b.partnerId } });

    // Someone assigned it while the admin was looking at an older board.
    const t = await scenario({
      trigger: 'INTERNAL_APPROVAL',
      first: a.partnerId,
      second: b.partnerId,
    });
    await t.move(t.first, 'TODO', 'IN_REVIEW').expect(200);
    const kept = await mails(() =>
      t
        .move(t.first, 'IN_REVIEW', 'APPROVED', {
          nextPartners: [{ activityId: t.second, partnerId: c.partnerId }],
        })
        .expect(200),
    );
    expect(kept.map((m) => m.to)).toEqual([a.email]);
    expect((await t.cards())[1]).toMatchObject({ partner: { id: b.partnerId } });

    // Straight to the client's approval: whoever does the next step is told once.
    const u = await scenario({ trigger: 'INTERNAL_APPROVAL', first: a.partnerId });
    await u.move(u.first, 'TODO', 'IN_REVIEW').expect(200);
    const once = await mails(() =>
      u
        .move(u.first, 'IN_REVIEW', 'CLIENT_APPROVED', {
          nextPartners: [{ activityId: u.second, partnerId: b.partnerId }],
        })
        .expect(200),
    );
    expect(once.map((m) => m.to).sort()).toEqual([a.email, b.email].sort());
  });

  it('next step with no executor and "associar depois": only who did it is told', async () => {
    const a = await executor();
    const s = await scenario({ trigger: 'CLIENT_APPROVAL', first: a.partnerId });
    await s.move(s.first, 'TODO', 'SENT_TO_CLIENT').expect(200);
    const sent = await mails(() =>
      s.move(s.first, 'SENT_TO_CLIENT', 'CLIENT_APPROVED').expect(200),
    );
    expect(sent.map((m) => m.to)).toEqual([a.email]);
    expect((await s.cards())[1]).toMatchObject({ state: 'TODO', partner: null });
  });

  it('an executor already set on the next step is never replaced', async () => {
    const [a, b, c] = [await executor(), await executor(), await executor()];
    const s = await scenario({
      trigger: 'CLIENT_APPROVAL',
      first: a.partnerId,
      second: b.partnerId,
    });
    await s.move(s.first, 'TODO', 'SENT_TO_CLIENT').expect(200);
    const sent = await mails(() =>
      s
        .move(s.first, 'SENT_TO_CLIENT', 'CLIENT_APPROVED', { nextPartnerId: c.partnerId })
        .expect(200),
    );
    expect(sent.map((m) => m.to).sort()).toEqual([a.email, b.email].sort());
    expect((await s.cards())[1].partner?.id).toBe(b.partnerId);
  });

  it('the executor of a waiting step already sees who does each step of the site, and only that', async () => {
    const [a, b, c] = [await executor(), await executor(), await executor()];
    const s = await scenario({
      trigger: 'CLIENT_APPROVAL',
      first: a.partnerId,
      second: b.partnerId,
    });
    await s.move(s.first, 'TODO', 'SENT_TO_CLIENT').expect(200);
    const nameOf = async (id: string) =>
      (await s.admin.get(`/partners/${id}`).expect(200)).body.name as string;

    const detail = (await b.me.get(`/activities/${s.second}`).expect(200)).body;
    expect(detail.state).toBe('BLOCKED');
    expect(detail.pipeline.slice(0, 2)).toMatchObject([
      {
        id: s.first,
        state: 'SENT_TO_CLIENT',
        executor: await nameOf(a.partnerId),
        deliveredAt: expect.any(String),
        sentAt: expect.any(String),
        clientApprovedAt: null,
      },
      { id: s.second, state: 'BLOCKED', executor: await nameOf(b.partnerId), deliveredAt: null },
    ]);
    // Only the name: no id nor e-mail of the other executor, and the other task stays closed.
    expect(JSON.stringify(detail)).not.toContain(a.partnerId);
    expect(JSON.stringify(detail)).not.toContain(a.email);
    await b.me.get(`/activities/${s.first}`).expect(404);
    await c.me.get(`/activities/${s.second}`).expect(404);
  });
});
