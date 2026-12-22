import { randomUUID } from 'node:crypto';

import { UserRole } from '../src/common/types/cls-user';
import { MailService } from '../src/modules/mail/mail.service';
import {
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
  blockedBy: string | null;
  deliverable: { name: string };
  partner: { id: string } | null;
  nextSteps: { id: string; name: string; partner: { id: string } | null }[];
}

describe('Steps in parallel: PPI and BOQ both wait for the Pré-Solução (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  /** A project with one site (package ready): Pré-Solução, PPI and a BOQ-like step after them. */
  async function scenario(trigger: 'INTERNAL_APPROVAL' | 'CLIENT_APPROVAL') {
    const admin = http(ctx.app, ctx.admin);
    const project = await createProject(ctx, { dependencyTrigger: trigger });
    const [solution, ppi] = project.pipeline;
    const code = `PS${randomUUID().slice(0, 4).toUpperCase()}`;
    await admin
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [{ line: 2, clientCode: code, siteCode: code, uf: 'SP' }],
      })
      .expect(200);
    const siteIds = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds, action: 'PACKAGE_READY' })
      .expect(200);

    // A document in the catalog (a random code: the catalog is shared by the other suites).
    const boqName = `BOQ ${code}`;
    const boq = (
      await admin
        .post('/catalog/deliverable-types')
        .send({ code: `B${code}`, name: boqName })
        .expect(201)
    ).body as { id: string };
    const pipeline = (parallel: boolean) =>
      admin
        .put(`/projects/${project.id}/pipeline`)
        .send({
          items: [
            { deliverableTypeId: solution.deliverableTypeId, slaBusinessDays: 5 },
            { deliverableTypeId: ppi.deliverableTypeId, slaBusinessDays: 10 },
            { deliverableTypeId: boq.id, slaBusinessDays: 10, parallelWithPrevious: parallel },
          ],
        })
        .expect(200);
    const cards = async () => {
      const items = (await admin.get(`/activities?projectId=${project.id}`).expect(200)).body
        .items as Card[];
      const of = (name: string) => items.find((c) => c.deliverable.name === name)!;
      return { s: of(solution.name), p: of(ppi.name), b: of(boqName) };
    };
    return { admin, project, solution, ppi, boqName, pipeline, cards };
  }

  async function executor() {
    const partner = await createPartner(ctx);
    const user = await userSession(ctx, UserRole.PARTNER, partner.id);
    return { partnerId: partner.id, email: user.email };
  }

  it('a step added in parallel is created on the existing sites and released with its sibling', async () => {
    const { admin, solution, ppi, boqName, pipeline, cards } = await scenario('INTERNAL_APPROVAL');
    const saved = (await pipeline(true)).body.pipeline as {
      name: string;
      parallelWithPrevious: boolean;
    }[];
    expect(saved.map((p) => [p.name, p.parallelWithPrevious])).toEqual([
      [solution.name, false],
      [ppi.name, false],
      [boqName, true],
    ]);

    // The existing site got the new step, waiting for the Pré-Solução like the PPI.
    let c = await cards();
    expect(c.s.nextSteps.map((n) => n.id)).toEqual([c.p.id, c.b.id]);
    expect(c.s.state).toBe('TODO');
    expect(c.p).toMatchObject({ state: 'BLOCKED', blockedBy: solution.name, nextSteps: [] });
    expect(c.b).toMatchObject({ state: 'BLOCKED', blockedBy: solution.name });

    // The Pré-Solução passes: both go to A fazer at once.
    await admin.put(`/activities/${c.s.id}/flow`).send({ status: 'PRE_COMPLETED' }).expect(200);
    c = await cards();
    expect([c.p.state, c.b.state]).toEqual(['TODO', 'TODO']);

    // It comes back: both automatic releases are undone.
    await admin.put(`/activities/${c.s.id}/flow`).send({ status: 'ACTIVE' }).expect(200);
    c = await cards();
    expect([c.p.state, c.b.state]).toEqual(['BLOCKED', 'BLOCKED']);

    // Not in parallel any more: the BOQ waits for the PPI again.
    await pipeline(false);
    c = await cards();
    expect(c.b).toMatchObject({ state: 'BLOCKED', blockedBy: ppi.name });
    expect(c.p.nextSteps.map((n) => n.id)).toEqual([c.b.id]);
    expect(c.s.nextSteps.map((n) => n.id)).toEqual([c.p.id]);
    await admin.put(`/activities/${c.s.id}/flow`).send({ status: 'PRE_COMPLETED' }).expect(200);
    c = await cards();
    expect([c.p.state, c.b.state]).toEqual(['TODO', 'BLOCKED']);
  });

  it('the client approves the Pré-Solução: who does the PPI and the BOQ is told, once per person', async () => {
    const { admin, project, pipeline, cards } = await scenario('CLIENT_APPROVAL');
    await pipeline(true);
    const [a, b] = [await executor(), await executor()];
    let c = await cards();
    await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [c.s.id], partnerId: a.partnerId })
      .expect(200);
    c = await cards();
    await admin
      .post(`/activities/${c.s.id}/move`)
      .send({ to: 'SENT_TO_CLIENT', expectedState: 'TODO' })
      .expect(200);
    c = await cards();
    expect(c.s.nextSteps).toEqual([
      { id: c.p.id, name: expect.any(String), partner: null },
      { id: c.b.id, name: expect.any(String), partner: null },
    ]);

    const spy = jest.spyOn(ctx.app.get(MailService), 'send');
    try {
      await admin
        .post(`/activities/${c.s.id}/move`)
        .send({
          to: 'CLIENT_APPROVED',
          expectedState: 'SENT_TO_CLIENT',
          nextPartners: [
            { activityId: c.p.id, partnerId: b.partnerId },
            { activityId: c.b.id, partnerId: b.partnerId },
          ],
        })
        .expect(200);
      const sent = spy.mock.calls.map(([m]) => m);
      // One e-mail to who made it, one to who does both next steps (naming both).
      expect(sent.map((m) => m.to).sort()).toEqual([a.email, b.email].sort());
      const toB = sent.find((m) => m.to === b.email)!;
      expect(toB.subject).toContain('As próximas etapas são suas');
      expect(toB.text).toContain(c.p.deliverable.name);
      expect(toB.text).toContain(c.b.deliverable.name);
    } finally {
      spy.mockRestore();
    }
    c = await cards();
    expect(c.p).toMatchObject({ state: 'TODO', partner: { id: b.partnerId } });
    expect(c.b).toMatchObject({ state: 'TODO', partner: { id: b.partnerId } });
  });
});
