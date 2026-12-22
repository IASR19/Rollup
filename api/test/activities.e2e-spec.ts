import { UserRole } from '../src/common/types/cls-user';
import { addBusinessDays, todaySaoPaulo } from '../src/shared/helpers/business-days';
import {
  allKeys,
  createPartner,
  createProject,
  http,
  setupApp,
  teardown,
  TestContext,
  userSession,
} from './helpers';

type Session = Awaited<ReturnType<typeof userSession>>['session'];

function sites(count: number, prefix: string) {
  return Array.from({ length: count }, (_, i) => ({
    line: i + 2,
    clientCode: `${prefix}-${i + 1}`,
    siteCode: `${prefix}${String(i + 1).padStart(3, '0')}`,
    name: `Site ${i + 1}`,
    uf: 'SP',
    city: 'Cidade Fictícia',
  }));
}

/** Uploads `content` through the multipart flow (local driver) and returns the stored file. */
async function upload(
  ctx: TestContext,
  session: Session,
  target:
    { purpose: 'SUBMISSION'; activityId: string } | { purpose: 'INPUT_PACKAGE'; siteId: string },
  fileName: string,
  content: Buffer,
) {
  const start = await http(ctx.app, session)
    .post('/files/uploads')
    .send({ ...target, fileName, size: content.length, contentType: 'application/pdf' });
  if (start.status !== 201) return start;
  const { fileId, partCount } = start.body as { fileId: string; partCount: number };
  expect(partCount).toBe(1);
  const urls = await http(ctx.app, session)
    .post(`/files/${fileId}/parts`)
    .send({ partNumbers: [1] });
  expect(urls.status).toBe(200);
  // The presigned URL is relative to the API (local driver); no session needed, the token authorizes.
  const put = await http(ctx.app)
    .put((urls.body.parts[0].url as string).replace(/^\/api/, ''))
    .set('Content-Type', 'application/octet-stream')
    .send(content);
  expect(put.status).toBe(200);
  const resumed = await http(ctx.app, session).get(`/files/${fileId}/parts`);
  expect(resumed.body.parts).toHaveLength(1);
  return http(ctx.app, session)
    .post(`/files/${fileId}/complete`)
    .send({ parts: [{ partNumber: 1, etag: put.headers.etag }] });
}

describe('Activities, transitions and files (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('runs the main flow: package → start → upload → deliver → reject → REV01 → approve → next unblocked', async () => {
    const project = await createProject(ctx, { confidential: true, nickname: 'Projeto Sigilo' });
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({ projectId: project.id, rows: sites(2, 'FLX') });
    const ids = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const partnerA = await createPartner(ctx);
    const partnerB = await createPartner(ctx);
    const a = await userSession(ctx, UserRole.PARTNER, partnerA.id);
    const b = await userSession(ctx, UserRole.PARTNER, partnerB.id);

    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: ids,
      action: 'ASSIGN_PARTNER',
      partnerId: partnerA.id,
    });
    const siteId = (await admin.get(`/sites?projectId=${project.id}&search=FLX-1`)).body.items[0]
      .id as string;

    // Input package: only the admin uploads it; the first attachment marks it ready and the SLA
    // clock starts (no "Marcar como pronto" needed).
    const pkg = await upload(
      ctx,
      a.session,
      { purpose: 'INPUT_PACKAGE', siteId },
      'levantamento.pdf',
      Buffer.from('pacote'),
    );
    expect(pkg.status).toBe(403);
    const pkgOk = await upload(
      ctx,
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId },
      'levantamento.pdf',
      Buffer.from('pacote'),
    );
    expect(pkgOk.status).toBe(200);
    const site = await admin.get(`/sites/${siteId}`).expect(200);
    expect(site.body.inputPackageReadyAt).toEqual(expect.any(String));

    const mine = await http(ctx.app, a.session).get('/activities/mine');
    expect(mine.status).toBe(200);
    expect(mine.body.items).toHaveLength(4);
    const first = (mine.body.items as any[]).find(
      (i) => i.site.id === siteId && i.state === 'TODO',
    );
    expect(first.project.name).toBe('Projeto Sigilo'); // confidential: nickname only
    expect(first.slaDueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(first.plannedDate).toBe(first.slaDueDate);
    // SQL deadline = the same business-day math as the code (weekends and holidays skipped).
    const [{ sla }] = await ctx.ds.query(
      `SELECT sla_business_days AS sla FROM project_deliverables WHERE id = $1`,
      [first.projectDeliverableId],
    );
    const holidays = new Set<string>(
      (await ctx.ds.query(`SELECT to_char(date, 'YYYY-MM-DD') AS d FROM holidays`)).map(
        (h: { d: string }) => h.d,
      ),
    );
    expect(first.slaDueDate).toBe(addBusinessDays(todaySaoPaulo(), sla, holidays));
    expect(first.actions).toEqual(['START']);
    expect(allKeys(mine.body).has('clientName')).toBe(false);

    // Isolation: the other company sees nothing and gets 404 on the id.
    expect((await http(ctx.app, b.session).get('/activities/mine')).body.items).toHaveLength(0);
    expect((await http(ctx.app, b.session).get(`/activities/${first.id}`)).status).toBe(404);
    const stolen = await http(ctx.app, b.session)
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'START', expectedState: 'TODO' });
    expect(stolen.status).toBe(404);

    // The partner sees the input package and can download it.
    const detail = await http(ctx.app, a.session).get(`/activities/${first.id}`);
    expect(detail.body.inputPackage).toHaveLength(1);
    const dl = await http(ctx.app, a.session).get(
      `/files/${detail.body.inputPackage[0].id}/download`,
    );
    expect(dl.status).toBe(200);
    const bytes = await http(ctx.app).get((dl.body.url as string).replace(/^\/api/, ''));
    expect(bytes.status).toBe(200);
    expect(Buffer.from(bytes.body as Buffer).toString()).toBe('pacote');
    expect(
      (await http(ctx.app, b.session).get(`/files/${detail.body.inputPackage[0].id}/download`))
        .status,
    ).toBe(404);

    const move = (s: Session, action: string, expectedState: string, extra: object = {}) =>
      http(ctx.app, s)
        .post(`/activities/${first.id}/transitions`)
        .send({ action, expectedState, ...extra });

    expect((await move(a.session, 'START', 'TODO')).status).toBe(200);
    // Stale screen: someone else already moved it.
    const stale = await move(a.session, 'START', 'TODO');
    expect(stale.status).toBe(409);
    expect(stale.body.errorCode).toBe('STALE_STATE');

    const noFile = await move(a.session, 'DELIVER', 'IN_PROGRESS');
    expect(noFile.body.errorCode).toBe('SUBMISSION_REQUIRED');

    const badType = await http(ctx.app, a.session)
      .post('/files/uploads')
      .send({ purpose: 'SUBMISSION', activityId: first.id, fileName: 'virus.exe', size: 10 });
    expect(badType.body.errorCode).toBe('FILE_TYPE_NOT_ALLOWED');

    const sub0 = await upload(
      ctx,
      a.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'meu arquivo.pdf',
      Buffer.from('rev0'),
    );
    expect(sub0.status).toBe(200);
    expect(sub0.body.name).toBe(`FLX001_${project.pipeline[0].code}_REV00.pdf`);
    expect((await http(ctx.app, b.session).get(`/files/${sub0.body.id}/download`)).status).toBe(
      404,
    );

    expect((await move(a.session, 'DELIVER', 'IN_PROGRESS')).body.activity.state).toBe('DELIVERED');
    // Partners cannot review.
    expect((await move(a.session, 'APPROVE', 'DELIVERED')).body.errorCode).toBe(
      'TRANSITION_FORBIDDEN',
    );

    const proj = await admin.get(`/projects/${project.id}`);
    const categoryId = proj.body.rejectionCategories[0].id as string;
    expect((await move(ctx.admin, 'REJECT', 'DELIVERED')).body.errorCode).toBe(
      'REJECTION_REASON_REQUIRED',
    );
    const rejected = await move(ctx.admin, 'REJECT', 'DELIVERED', {
      rejectionCategoryId: categoryId,
      reason: 'Falta a cota da torre.',
    });
    expect(rejected.status).toBe(200);
    expect(rejected.body.activity).toMatchObject({
      state: 'IN_PROGRESS',
      revision: 1,
      reworkSource: 'INTERNAL',
    });

    // REV00 file does not count for REV01.
    expect((await move(a.session, 'DELIVER', 'IN_PROGRESS')).body.errorCode).toBe(
      'SUBMISSION_REQUIRED',
    );
    const sub1 = await upload(
      ctx,
      a.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'corrigido.pdf',
      Buffer.from('rev1'),
    );
    expect(sub1.body.name).toBe(`FLX001_${project.pipeline[0].code}_REV01.pdf`);
    const sub1b = await upload(
      ctx,
      a.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'anexo.pdf',
      Buffer.from('rev1b'),
    );
    expect(sub1b.body.name).toBe(`FLX001_${project.pipeline[0].code}_REV01_2.pdf`);
    expect((await move(a.session, 'DELIVER', 'IN_PROGRESS')).status).toBe(200);
    const approved = await move(ctx.admin, 'APPROVE', 'DELIVERED');
    expect(approved.body.activity.state).toBe('APPROVED');
    expect(approved.body.activity.actualDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Next deliverable of the site is unblocked and its SLA starts.
    const after = await http(ctx.app, a.session).get(`/activities/mine?projectId=${project.id}`);
    const next = (after.body.items as any[]).find((i) => i.site.id === siteId && i.id !== first.id);
    expect(next.state).toBe('TODO');
    expect(next.slaDueDate).not.toBeNull();

    // Forecast by the partner, with history.
    const fc = await http(ctx.app, a.session)
      .put(`/activities/${next.id}/forecast`)
      .send({ forecastDate: '2026-12-20', note: 'Equipe em campo' });
    expect(fc.status).toBe(200);
    expect(fc.body.forecastDate).toBe('2026-12-20');
    expect(fc.body.history[0]).toMatchObject({ kind: 'FORECAST', reason: 'Equipe em campo' });

    // Partner-facing history: internal people appear as the team, reassignment data is hidden.
    const hist = (await http(ctx.app, a.session).get(`/activities/${first.id}`)).body;
    const rejectEvent = (hist.history as any[]).find((e) => e.action === 'REJECT');
    expect(rejectEvent).toMatchObject({
      userName: 'Equipe Rollup',
      reason: 'Falta a cota da torre.',
      revision: 0,
    });
    expect(
      (hist.history as any[]).filter((e) => e.kind === 'ASSIGN').every((e) => e.data === null),
    ).toBe(true);
    expect(hist.submissions).toHaveLength(3);

    // Trail on the site timeline: each revision, who did what and why it was rejected.
    const [adminName] = (
      await ctx.ds.query(
        `SELECT u.name FROM activity_events e JOIN users u ON u.id = e.created_by
          WHERE e.activity_id = $1 AND e.action = 'APPROVE'`,
        [first.id as string],
      )
    ).map((r: { name: string }) => r.name);
    type Trail = {
      revision: number;
      entries: { kind: string; by: string; category: string | null; reason: string | null }[];
    }[];
    const firstId = first.id as string;
    const nextId = next.id as string;
    type Detail = { pipeline: { id: string; trail: Trail }[] };
    const step = (body: Detail, id: string) => body.pipeline.find((p) => p.id === id)!;
    const adminView = (await admin.get(`/activities/${firstId}`).expect(200)).body as Detail;
    const partnerView = hist as Detail;
    const trail = step(adminView, firstId).trail;
    expect(trail.map((r) => [r.revision, r.entries.map((e) => e.kind)])).toEqual([
      [0, ['STARTED', 'DELIVERED', 'REJECTED']],
      [1, ['DELIVERED', 'APPROVED']],
    ]);
    expect(trail[0].entries[2]).toMatchObject({
      by: adminName,
      category: proj.body.rejectionCategories[0].label,
      reason: 'Falta a cota da torre.',
    });
    expect(trail[1].entries[1].by).toBe(adminName);
    // The executor: only this task's trail, with the team instead of internal names.
    const partnerTrail = step(partnerView, firstId).trail;
    expect(partnerTrail[0].entries[2].by).toBe('Equipe Rollup');
    expect(step(partnerView, nextId).trail).toEqual([]);

    // Logical delete: the row stays, the file disappears from lists. The executor only deletes
    // files of the revision in progress (I113): an approved one is refused.
    expect((await http(ctx.app, a.session).delete(`/files/${sub1b.body.id}`)).status).toBe(400);
    expect((await admin.delete(`/files/${sub1b.body.id}`)).status).toBe(204);
    const kept = await ctx.ds.query(`SELECT deleted_at FROM files WHERE id = $1`, [sub1b.body.id]);
    expect(kept[0].deleted_at).not.toBeNull();
    expect(
      (await http(ctx.app, a.session).get(`/activities/${first.id}`)).body.submissions,
    ).toHaveLength(2);
    expect((await http(ctx.app, a.session).get(`/files/${sub1b.body.id}/download`)).status).toBe(
      404,
    );

    // Admin board and audit of downloads.
    const board = await admin.get(`/activities?projectId=${project.id}`);
    expect(board.body.items).toHaveLength(4);
    expect(board.body.items[0].project.name).toBe(project.name);
    const audits = await ctx.ds.query(
      `SELECT COUNT(*)::int AS n FROM audit_logs WHERE action = 'file.download'`,
    );
    expect(audits[0].n).toBeGreaterThanOrEqual(1);
  });

  it('client stage: send, return with new revision and client approval (admin only)', async () => {
    const project = await createProject(ctx, { dependencyTrigger: 'CLIENT_APPROVAL' });
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({ projectId: project.id, rows: sites(1, 'CLI') });
    const ids = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: ids,
      action: 'ASSIGN_PARTNER',
      partnerId: partner.id,
    });
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: ids, action: 'PACKAGE_READY' });
    const [first, second] = (
      await admin.get(`/activities?projectId=${project.id}`)
    ).body.items.sort((x: any, y: any) => (x.state === 'TODO' ? -1 : y.state === 'TODO' ? 1 : 0));
    expect(second.state).toBe('BLOCKED');
    expect(second.blockedBy).toBe(first.deliverable.name);

    const move = (s: Session, action: string, expectedState: string, extra: object = {}) =>
      http(ctx.app, s)
        .post(`/activities/${first.id}/transitions`)
        .send({ action, expectedState, ...extra });
    await move(p.session, 'START', 'TODO');
    await upload(
      ctx,
      p.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'a.pdf',
      Buffer.from('x'),
    );
    await move(p.session, 'DELIVER', 'IN_PROGRESS');
    await move(ctx.admin, 'START_REVIEW', 'DELIVERED');
    await move(ctx.admin, 'APPROVE', 'IN_REVIEW');
    // Internal approval is not enough for this project's trigger.
    expect((await admin.get(`/activities/${second.id}`)).body.state).toBe('BLOCKED');
    expect((await move(p.session, 'SEND_TO_CLIENT', 'APPROVED')).body.errorCode).toBe(
      'TRANSITION_FORBIDDEN',
    );
    await move(ctx.admin, 'SEND_TO_CLIENT', 'APPROVED');
    const categoryId = (await admin.get(`/projects/${project.id}`)).body.rejectionCategories[0].id;
    const returned = await move(ctx.admin, 'CLIENT_RETURN', 'SENT_TO_CLIENT', {
      rejectionCategoryId: categoryId,
      reason: 'Cliente pediu ajuste.',
    });
    expect(returned.body.activity).toMatchObject({
      state: 'IN_PROGRESS',
      revision: 1,
      reworkSource: 'CLIENT',
      actualDate: null,
    });

    await upload(
      ctx,
      p.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'b.pdf',
      Buffer.from('y'),
    );
    await move(p.session, 'DELIVER', 'IN_PROGRESS');
    await move(ctx.admin, 'APPROVE', 'DELIVERED');
    await move(ctx.admin, 'SEND_TO_CLIENT', 'APPROVED');
    expect((await move(ctx.admin, 'CLIENT_APPROVE', 'SENT_TO_CLIENT')).body.activity.state).toBe(
      'CLIENT_APPROVED',
    );
    expect((await admin.get(`/activities/${second.id}`)).body.state).toBe('TODO');
    const site = await admin.get(`/sites/${ids[0]}`);
    expect(site.body.stage).toBe(`DELIV:${project.pipeline[1].id}`);
  });

  it('the board search takes several sites separated by ";"', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({ projectId: project.id, rows: sites(3, 'MSR') });
    const found = async (search: string) => {
      const res = await admin
        .get(`/activities?projectId=${project.id}&projectDeliverableId=${project.pipeline[0].id}`)
        .query({ search })
        .expect(200);
      return (res.body.items as { site: { siteCode: string } }[])
        .map((i) => i.site.siteCode)
        .sort();
    };
    expect(await found('MSR001')).toEqual(['MSR001']);
    expect(await found(' msr001 ; MSR-3;;MSR001; ')).toEqual(['MSR001', 'MSR003']);
    expect(await found(' ; ')).toHaveLength(3);
    expect(await found('MSR001; nada')).toEqual(['MSR001']);
  });

  it('admin plans one activity and the board filters overdue work', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({ projectId: project.id, rows: sites(3, 'PLN') });
    const board = await admin.get(
      `/activities?projectId=${project.id}&projectDeliverableId=${project.pipeline[0].id}`,
    );
    expect(board.body.items).toHaveLength(3);
    const target = board.body.items[0];
    const partner = await createPartner(ctx);
    const res = await admin
      .patch(`/activities/${target.id}`)
      .send({ partnerId: partner.id, plannedDate: '2026-01-05' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      plannedDate: '2026-01-05',
      dueDate: '2026-01-05',
      overdue: true,
    });
    expect(res.body.partner.id).toBe(partner.id);
    const late = await admin.get(`/activities?projectId=${project.id}&overdue=true`);
    expect(late.body.items.map((i: any) => i.id)).toEqual([target.id]);
    expect(
      (await admin.patch(`/activities/${target.id}`).send({ actualDate: '2026-01-04' })).body
        .errorCode,
    ).toBe('VALIDATION_FAILED');
  });
});
