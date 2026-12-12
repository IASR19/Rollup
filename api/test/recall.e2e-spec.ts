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
  uploadSmall,
  userSession,
} from './helpers';

type Session = Awaited<ReturnType<typeof userSession>>['session'];

/** The executor takes back a delivery nobody has started reviewing (decision I113). */
describe('Recall a delivery (e2e)', () => {
  let ctx: TestContext;
  let project: Awaited<ReturnType<typeof createProject>>;
  let activityId: string;
  let a: Session;
  let b: Session;

  beforeAll(async () => {
    ctx = await setupApp();
    const admin = http(ctx.app, ctx.admin);
    project = await createProject(ctx);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'RCL-1', siteCode: 'RC001', uf: 'SP' }],
    });
    const ids = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const pa = await createPartner(ctx);
    const pb = await createPartner(ctx);
    a = (await userSession(ctx, UserRole.PARTNER, pa.id)).session;
    b = (await userSession(ctx, UserRole.PARTNER, pb.id)).session;
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: ids, action: 'ASSIGN_PARTNER', partnerId: pa.id });
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: ids, action: 'PACKAGE_READY' });
    const board = await admin.get(
      `/activities?projectId=${project.id}&projectDeliverableId=${project.pipeline[0].id}`,
    );
    activityId = board.body.items[0].id;
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  const move = (s: Session, body: object) =>
    http(ctx.app, s).post(`/activities/${activityId}/transitions`).send(body);
  const upload = (s: Session, name: string) =>
    uploadSmall(ctx, s, { purpose: 'SUBMISSION', activityId }, name, Buffer.from(name));
  const rows = <T>(sql: string, params: unknown[]): Promise<T[]> => ctx.ds.query(sql, params);
  const del = (s: Session, fileId: string) => http(ctx.app, s).delete(`/files/${fileId}`);
  const liveFiles = async () =>
    (
      await rows<{ id: string }>(
        `SELECT id FROM files WHERE activity_id = $1 AND kind = 'SUBMISSION' AND deleted_at IS NULL`,
        [activityId],
      )
    ).map((f) => f.id);

  it('e-mails the admins on delivery; the executor recalls it, swaps files and delivers again', async () => {
    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    await move(a, { action: 'START', expectedState: 'TODO' }).expect(200);
    const first = (await upload(a, 'v1.pdf')).body.id as string;
    const delivered = await move(a, { action: 'DELIVER', expectedState: 'IN_PROGRESS' });
    expect(delivered.status).toBe(200);
    expect(delivered.body.activity.actions).toEqual(['RECALL']);

    const toAdmin = () => mail.mock.calls.map(([m]) => m).filter((m) => m.to === ADMIN.email);
    expect(toAdmin().map((m) => m.subject)).toEqual(['Rollup — Nova entrega para revisar']);

    // Delivered: the files are what was delivered, nobody else may recall it, nor the admin.
    expect((await del(a, first)).status).toBe(400);
    expect((await move(b, { action: 'RECALL', expectedState: 'DELIVERED' })).status).toBe(404);
    expect(
      (await move(ctx.admin, { action: 'RECALL', expectedState: 'DELIVERED' })).body.errorCode,
    ).toBe('TRANSITION_FORBIDDEN');

    const recalled = await move(a, { action: 'RECALL', expectedState: 'DELIVERED' });
    expect(recalled.status).toBe(200);
    expect(recalled.body.activity).toMatchObject({ state: 'IN_PROGRESS', revision: 0 });
    expect(toAdmin().map((m) => m.subject)).toEqual([
      'Rollup — Nova entrega para revisar',
      'Rollup — Entrega resgatada pelo executor',
    ]);
    const [{ first_delivered_at }] = await ctx.ds.query(
      `SELECT first_delivered_at FROM activities WHERE id = $1`,
      [activityId],
    );
    expect(first_delivered_at).not.toBeNull();

    // In progress again: another company cannot touch the file, the executor can.
    expect((await del(b, first)).status).toBe(404);
    expect((await del(a, first)).status).toBe(204);
    expect(await liveFiles()).toEqual([]);
    const second = (await upload(a, 'v2.pdf')).body.id as string;
    expect(await liveFiles()).toEqual([second]);
    await move(a, { action: 'DELIVER', expectedState: 'IN_PROGRESS' }).expect(200);
    expect(toAdmin()).toHaveLength(3);
    mail.mockRestore();
  });

  it('cannot recall once the review started; a rejection e-mails the executor', async () => {
    const admin = http(ctx.app, ctx.admin);
    await move(ctx.admin, { action: 'START_REVIEW', expectedState: 'DELIVERED' }).expect(200);
    expect((await move(a, { action: 'RECALL', expectedState: 'IN_REVIEW' })).body.errorCode).toBe(
      'TRANSITION_NOT_ALLOWED',
    );

    const executor = await rows<{ email: string }>(
      `SELECT email FROM users WHERE partner_id = (
        SELECT partner_id FROM activities WHERE id = $1)`,
      [activityId],
    );
    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    const categoryId = (await admin.get(`/projects/${project.id}`)).body.rejectionCategories[0].id;
    await move(ctx.admin, {
      action: 'REJECT',
      expectedState: 'IN_REVIEW',
      rejectionCategoryId: categoryId,
      reason: 'Cotas erradas',
    }).expect(200);
    const sent = mail.mock.calls.map(([m]) => m).filter((m) => m.to === executor[0].email);
    expect(sent.map((m) => m.subject)).toEqual(['Rollup — Entrega reprovada']);
    expect(sent[0].text).toContain('Cotas erradas');
    mail.mockRestore();

    // The old revision's file stays as it was delivered.
    const [old] = await rows<{ id: string }>(
      `SELECT id FROM files WHERE activity_id = $1 AND revision = 0 AND deleted_at IS NULL`,
      [activityId],
    );
    expect((await del(a, old.id)).status).toBe(400);
  });

  it('PMO users cannot delete files', async () => {
    const pmo = await userSession(ctx, UserRole.PMO);
    const [f] = await rows<{ id: string }>(
      `SELECT id FROM files WHERE activity_id = $1 AND deleted_at IS NULL LIMIT 1`,
      [activityId],
    );
    expect((await del(pmo.session, f.id)).status).toBe(403);
  });
});
