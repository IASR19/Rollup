import { UserRole } from '../src/common/types/cls-user';
import {
  createPartner,
  createProject,
  CRON_SECRET,
  http,
  setupApp,
  teardown,
  TestContext,
  uploadSmall,
  userSession,
} from './helpers';

type Session = Awaited<ReturnType<typeof userSession>>['session'];

describe('Reviews, issues and notifications (e2e)', () => {
  let ctx: TestContext;
  let project: Awaited<ReturnType<typeof createProject>>;
  let activityId: string;
  let otherActivityId: string;
  let a: Session;
  let b: Session;

  beforeAll(async () => {
    ctx = await setupApp();
    const admin = http(ctx.app, ctx.admin);
    project = await createProject(ctx);
    const rows = [1, 2].map((i) => ({
      line: i + 1,
      clientCode: `REV-${i}`,
      siteCode: `RV00${i}`,
      uf: 'SP',
    }));
    await admin.post('/sites/import/commit').send({ projectId: project.id, rows });
    const ids = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const pa = await createPartner(ctx);
    const pb = await createPartner(ctx);
    a = (await userSession(ctx, UserRole.PARTNER, pa.id)).session;
    b = (await userSession(ctx, UserRole.PARTNER, pb.id)).session;
    const site1 = (await admin.get(`/sites?projectId=${project.id}&search=REV-1`)).body.items[0].id;
    const site2 = ids.find((id) => id !== site1)!;
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: [site1],
      action: 'ASSIGN_PARTNER',
      partnerId: pa.id,
    });
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: [site2],
      action: 'ASSIGN_PARTNER',
      partnerId: pb.id,
    });
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: ids, action: 'PACKAGE_READY' });
    const board = await admin.get(
      `/activities?projectId=${project.id}&projectDeliverableId=${project.pipeline[0].id}`,
    );
    activityId = board.body.items.find((i: any) => i.site.id === site1).id;
    otherActivityId = board.body.items.find((i: any) => i.site.id === site2).id;
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('notifies the assigned company', async () => {
    const bell = await http(ctx.app, a).get('/notifications');
    expect(bell.status).toBe(200);
    expect(bell.body.unread).toBeGreaterThanOrEqual(1);
    expect(bell.body.items[0]).toMatchObject({ kind: 'ASSIGNED', link: '/parceiro' });
    const read = await http(ctx.app, a).post('/notifications/read').send({});
    expect(read.body.unread).toBe(0);
  });

  it('internal review with checklist and attachment, visible to the partner only after the decision', async () => {
    const admin = http(ctx.app, ctx.admin);
    await admin
      .put(`/projects/${project.id}/checklists/${project.pipeline[0].deliverableTypeId}`)
      .send({
        items: [{ label: 'Cotas da torre conferidas' }, { label: 'Carimbo preenchido' }],
      });
    const move = (s: Session, body: object) =>
      http(ctx.app, s).post(`/activities/${activityId}/transitions`).send(body);
    await move(a, { action: 'START', expectedState: 'TODO' });
    await uploadSmall(ctx, a, { purpose: 'SUBMISSION', activityId }, 'doc.pdf', Buffer.from('v0'));
    await move(a, { action: 'DELIVER', expectedState: 'IN_PROGRESS' });

    // The admin heard about the delivery.
    const adminBell = await admin.get('/notifications?unread=true');
    expect(
      adminBell.body.items.some(
        (n: any) => n.kind === 'DELIVERED' && n.link === `/admin/atividades/${activityId}`,
      ),
    ).toBe(true);

    const detail = (await admin.get(`/activities/${activityId}`)).body;
    expect(detail.checklist).toHaveLength(2);
    // Partners cannot attach review files; the admin can.
    expect(
      (
        await uploadSmall(
          ctx,
          a,
          { purpose: 'REVIEW_ATTACHMENT', activityId },
          'x.pdf',
          Buffer.from('x'),
        )
      ).status,
    ).toBe(403);
    const att = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'REVIEW_ATTACHMENT', activityId },
      'marcacoes.pdf',
      Buffer.from('redline'),
    );
    expect(att.status).toBe(200);
    expect((await http(ctx.app, a).get(`/files/${att.body.id}/download`)).status).toBe(404);
    expect((await admin.get(`/activities/${activityId}`)).body.pendingAttachments).toHaveLength(1);

    const [c1, c2] = detail.checklist as { id: string }[];
    const categoryId = (await admin.get(`/projects/${project.id}`)).body.rejectionCategories[0].id;
    const noChecklist = await move(ctx.admin, {
      action: 'REJECT',
      expectedState: 'DELIVERED',
      rejectionCategoryId: categoryId,
      reason: 'Cotas erradas',
    });
    expect(noChecklist.body.errorCode).toBe('CHECKLIST_INCOMPLETE');
    const approveWithFail = await move(ctx.admin, {
      action: 'APPROVE',
      expectedState: 'DELIVERED',
      checklist: [
        { itemId: c1.id, ok: false },
        { itemId: c2.id, ok: true },
      ],
    });
    expect(approveWithFail.body.errorCode).toBe('CHECKLIST_INCOMPLETE');
    const rejected = await move(ctx.admin, {
      action: 'REJECT',
      expectedState: 'DELIVERED',
      rejectionCategoryId: categoryId,
      reason: 'Cotas erradas',
      checklist: [
        { itemId: c1.id, ok: false },
        { itemId: c2.id, ok: true },
      ],
    });
    expect(rejected.status).toBe(200);

    const seen = (await http(ctx.app, a).get(`/activities/${activityId}`)).body;
    expect(seen.reviews).toHaveLength(1);
    expect(seen.reviews[0]).toMatchObject({
      stage: 'INTERNAL',
      outcome: 'REJECTED',
      reason: 'Cotas erradas',
      reviewer: 'Equipe Rollup',
      revision: 0,
    });
    expect(seen.reviews[0].checklist.map((c: any) => c.ok)).toEqual([false, true]);
    expect(seen.reviews[0].attachments).toHaveLength(1);
    expect(seen.checklist).toEqual([]);
    expect((await http(ctx.app, a).get(`/files/${att.body.id}/download`)).status).toBe(200);
    expect((await http(ctx.app, b).get(`/files/${att.body.id}/download`)).status).toBe(404);

    const bell = await http(ctx.app, a).get('/notifications?unread=true');
    expect(bell.body.items[0]).toMatchObject({ kind: 'REWORK', title: 'Entrega reprovada' });

    // REV01 approved with every item ok.
    await uploadSmall(ctx, a, { purpose: 'SUBMISSION', activityId }, 'doc2.pdf', Buffer.from('v1'));
    await move(a, { action: 'DELIVER', expectedState: 'IN_PROGRESS' });
    const approved = await move(ctx.admin, {
      action: 'APPROVE',
      expectedState: 'DELIVERED',
      checklist: [
        { itemId: c1.id, ok: true },
        { itemId: c2.id, ok: true },
      ],
    });
    expect(approved.body.activity.reviews[0]).toMatchObject({ outcome: 'APPROVED', revision: 1 });

    // Client answer: recorded as a CLIENT review (no checklist).
    await move(ctx.admin, { action: 'SEND_TO_CLIENT', expectedState: 'APPROVED' });
    const client = await move(ctx.admin, {
      action: 'CLIENT_APPROVE',
      expectedState: 'SENT_TO_CLIENT',
    });
    expect(client.body.activity.reviews[0]).toMatchObject({
      stage: 'CLIENT',
      outcome: 'APPROVED',
      checklist: null,
    });
  });

  it('issues: partner opens on its activity, cannot reach others, resolves only its own', async () => {
    const admin = http(ctx.app, ctx.admin);
    const mine = await http(ctx.app, a)
      .post('/issues')
      .send({ activityId, title: 'Falta foto da base', owner: 'ROLLUP' });
    expect(mine.status).toBe(201);
    expect(mine.body).toMatchObject({
      status: 'OPEN',
      ownerLabel: 'Equipe Rollup',
      canResolve: false,
    });
    expect(
      (
        await http(ctx.app, a)
          .post('/issues')
          .send({ activityId: otherActivityId, title: 'Teste', owner: 'ROLLUP' })
      ).status,
    ).toBe(404);
    const siteLevel = await http(ctx.app, a)
      .post('/issues')
      .send({ siteId: mine.body.site.id, title: 'Teste', owner: 'ROLLUP' });
    expect(siteLevel.body.errorCode).toBe('ISSUE_NOT_ALLOWED');
    expect(
      (await http(ctx.app, a).post(`/issues/${mine.body.id}/resolve`).send({})).body.errorCode,
    ).toBe('ISSUE_NOT_ALLOWED');

    const forPartner = await admin
      .post('/issues')
      .send({ activityId, title: 'Enviar ART assinada', owner: 'PARTNER', dueDate: '2026-12-20' });
    const forB = await admin
      .post('/issues')
      .send({ activityId: otherActivityId, title: 'Outra empresa', owner: 'PARTNER' });
    expect(forB.status).toBe(201);
    const list = await http(ctx.app, a).get('/issues?status=OPEN');
    expect(list.body.items.map((i: any) => i.id).sort()).toEqual(
      [mine.body.id, forPartner.body.id].sort(),
    );
    expect((await http(ctx.app, a).post(`/issues/${forB.body.id}/resolve`).send({})).status).toBe(
      404,
    );

    const resolved = await http(ctx.app, a)
      .post(`/issues/${forPartner.body.id}/resolve`)
      .send({ resolution: 'ART anexada' });
    expect(resolved.body).toMatchObject({ status: 'RESOLVED', resolution: 'ART anexada' });
    const adminBell = await admin.get('/notifications?unread=true');
    expect(
      adminBell.body.items.some(
        (n: any) => n.kind === 'ISSUE' && n.title === 'Pendência resolvida',
      ),
    ).toBe(true);
    expect((await admin.post(`/issues/${forPartner.body.id}/reopen`)).body.status).toBe('OPEN');
  });

  it('daily digest is sent once a day and lists each late task to its executor', async () => {
    await ctx.ds.query(
      `UPDATE activities SET replanned_date = (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1 WHERE id = $1`,
      [otherActivityId],
    );
    const cron = () =>
      http(ctx.app).get('/cron/daily').set('Authorization', `Bearer ${CRON_SECRET}`);
    const first = await cron();
    expect(first.status).toBe(200);
    expect(first.body.digest.sent).toBeGreaterThan(0);
    expect((await cron()).body.digest).toMatchObject({ sent: 0, skipped: 'already-sent' });
    const bell = await http(ctx.app, b).get('/notifications');
    const digest = bell.body.items.find((n: any) => n.kind === 'DIGEST');
    expect(digest.body).toMatch(/pendência/);
    expect(digest.body).toMatch(/^Atrasadas \(1\)\n• RV002 · .+ \(.+\): venceu em \d{2}\/\d{2}/);
    expect(digest.link).toBe(`/parceiro/atividades/${otherActivityId}`);
    // The other executor's digest never mentions this task.
    const otherBell = await http(ctx.app, a).get('/notifications');
    const otherDigest = otherBell.body.items.find((n: any) => n.kind === 'DIGEST');
    expect(otherDigest?.body ?? '').not.toMatch(/RV002/);
  });
});
