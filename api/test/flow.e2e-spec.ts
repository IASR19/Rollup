import { UserRole } from '../src/common/types/cls-user';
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

function sites(count: number, prefix: string) {
  return Array.from({ length: count }, (_, i) => ({
    line: i + 2,
    clientCode: `${prefix}-${i + 1}`,
    siteCode: `${prefix}${String(i + 1).padStart(3, '0')}`,
    uf: 'SP',
  }));
}

describe('Site flow: parallel steps, delivery release, steps done before / not applicable (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  async function scenario(prefix: string, count = 1) {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin
      .post('/sites/import/commit')
      .send({ projectId: project.id, rows: sites(count, prefix) });
    const ids = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const partner = await createPartner(ctx);
    const exec = await userSession(ctx, UserRole.PARTNER, partner.id);
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: ids,
      action: 'ASSIGN_PARTNER',
      partnerId: partner.id,
    });
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: ids, action: 'PACKAGE_READY' });
    const steps = async (siteId: string) =>
      ((await admin.get(`/sites/${siteId}`)).body.activities as any[]).map((a) => ({
        id: a.id as string,
        code: a.deliverableCode as string,
        state: a.state as string,
        released: a.deliveryReleased as boolean,
      }));
    return { project, admin, ids, exec, steps };
  }

  it('the next step can be started early but only delivered once released (manual or by approval)', async () => {
    const { admin, ids, exec, steps } = await scenario('PAR');
    const [first, second] = await steps(ids[0]);
    expect(first).toMatchObject({ state: 'TODO', released: true });
    expect(second).toMatchObject({ state: 'BLOCKED', released: false });

    const me = http(ctx.app, exec.session);
    // The waiting step shows up in the executor's open work and can be started now.
    const open = await me.get('/activities/mine?open=true');
    expect((open.body.items as any[]).map((i) => i.id)).toContain(second.id);
    const card = (open.body.items as any[]).find((i) => i.id === second.id);
    expect(card.blockedBy).toBeTruthy();
    expect(card.actions).toContain('START');
    await me
      .post(`/activities/${second.id}/transitions`)
      .send({ action: 'START', expectedState: 'BLOCKED' })
      .expect(200);
    const up = await uploadSmall(
      ctx,
      exec.session,
      { purpose: 'SUBMISSION', activityId: second.id },
      'ppi.pdf',
      Buffer.from('ppi'),
    );
    expect(up.status).toBe(200);
    // No SLA while waiting: never late before the release.
    let detail = await me.get(`/activities/${second.id}`).expect(200);
    expect(detail.body.slaDueDate).toBeNull();
    const early = await me
      .post(`/activities/${second.id}/transitions`)
      .send({ action: 'DELIVER', expectedState: 'IN_PROGRESS' });
    expect(early.status).toBe(400);
    expect(early.body.errorCode).toBe('DELIVERY_NOT_RELEASED');

    // Only the admin releases by hand; the executor is notified and the SLA clock starts.
    expect((await me.post(`/activities/${second.id}/release`)).status).toBe(403);
    detail = await admin.post(`/activities/${second.id}/release`).expect(200);
    expect(detail.body).toMatchObject({ deliveryReleased: true, deliveryReleaseSource: 'MANUAL' });
    expect(detail.body.slaDueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const bell = await me.get('/notifications').expect(200);
    expect((bell.body.items as any[]).some((n) => n.kind === 'RELEASED')).toBe(true);
    await me
      .post(`/activities/${second.id}/transitions`)
      .send({ action: 'DELIVER', expectedState: 'IN_PROGRESS' })
      .expect(200);
  });

  it('approving a step releases the next one automatically', async () => {
    const { admin, ids, exec, steps } = await scenario('AUT');
    const [first, second] = await steps(ids[0]);
    const me = http(ctx.app, exec.session);
    await me
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'START', expectedState: 'TODO' })
      .expect(200);
    await uploadSmall(
      ctx,
      exec.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'a.pdf',
      Buffer.from('a'),
    );
    await me
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'DELIVER', expectedState: 'IN_PROGRESS' })
      .expect(200);
    await admin
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'APPROVE', expectedState: 'DELIVERED' })
      .expect(200);
    const after = await admin.get(`/activities/${second.id}`).expect(200);
    expect(after.body).toMatchObject({
      state: 'TODO',
      deliveryReleased: true,
      deliveryReleaseSource: 'AUTO',
    });
  });

  it('a step done before Rollup releases the next one; not applicable is skipped; both stay out of queues', async () => {
    const { project, admin, ids, steps } = await scenario('FLW', 3);
    const pipeline = project.pipeline;
    // Bulk: first step was already done before Rollup on every selected site.
    const bulk = await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: ids,
      action: 'SET_FLOW',
      projectDeliverableId: pipeline[0].id,
      flowStatus: 'PRE_COMPLETED',
    });
    expect(bulk.status).toBe(200);
    expect(bulk.body.updated).toBe(3);
    let [first, second] = await steps(ids[0]);
    expect(first.state).toBe('PRE_COMPLETED');
    expect(second).toMatchObject({ state: 'TODO', released: true });

    // Not applicable: the site's flow skips it and the stage moves on to what is left.
    await admin.put(`/activities/${second.id}/flow`).send({ status: 'NOT_APPLICABLE' }).expect(200);
    [first, second] = await steps(ids[0]);
    expect(second.state).toBe('NOT_APPLICABLE');
    const notMine = await admin.get(`/activities?projectId=${project.id}&open=true`);
    expect((notMine.body.items as any[]).some((i) => i.id === second.id || i.id === first.id)).toBe(
      false,
    );

    // Back in the flow: waits again for the release.
    await admin.put(`/activities/${second.id}/flow`).send({ status: 'ACTIVE' }).expect(200);
    [, second] = await steps(ids[0]);
    expect(second).toMatchObject({ state: 'TODO', released: true });
    // Nobody can start or deliver a step outside the flow.
    await admin.put(`/activities/${second.id}/flow`).send({ status: 'NOT_APPLICABLE' }).expect(200);
    const start = await admin
      .post(`/activities/${second.id}/transitions`)
      .send({ action: 'START', expectedState: 'NOT_APPLICABLE' });
    expect(start.status).toBe(400);
  });

  it('a step that already had a delivery cannot leave the flow', async () => {
    const { admin, ids, exec, steps } = await scenario('LCK');
    const [first] = await steps(ids[0]);
    const me = http(ctx.app, exec.session);
    await me
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'START', expectedState: 'TODO' })
      .expect(200);
    await uploadSmall(
      ctx,
      exec.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'a.pdf',
      Buffer.from('a'),
    );
    await me
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'DELIVER', expectedState: 'IN_PROGRESS' })
      .expect(200);
    const res = await admin.put(`/activities/${first.id}/flow`).send({ status: 'PRE_COMPLETED' });
    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('FLOW_NOT_EDITABLE');
  });
});
