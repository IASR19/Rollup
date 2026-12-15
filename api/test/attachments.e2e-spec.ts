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

describe('Input package: attachment fields and task attachments (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('files attachments under named fields; task attachments reach only that task executor', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    const fields = await admin
      .put(`/projects/${project.id}/attachment-fields`)
      .send({ items: [{ label: 'Projeto antigo' }, { label: 'Pasta de fotos' }] })
      .expect(200);
    const [oldProject, photos] = fields.body.attachmentFields as { id: string; label: string }[];
    expect(oldProject.label).toBe('Projeto antigo');

    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'ANX-1', siteCode: 'ANX001', uf: 'SP' }],
    });
    const [siteId] = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const [step1, step2] = project.pipeline;
    const pa = await createPartner(ctx);
    const pb = await createPartner(ctx);
    const a = await userSession(ctx, UserRole.PARTNER, pa.id);
    const b = await userSession(ctx, UserRole.PARTNER, pb.id);
    for (const [partner, step] of [
      [pa, step1],
      [pb, step2],
    ] as const)
      await admin.post('/sites/bulk').send({
        projectId: project.id,
        siteIds: [siteId],
        action: 'ASSIGN_PARTNER',
        partnerId: partner.id,
        projectDeliverableId: step.id,
      });
    const site = await admin.get(`/sites/${siteId}`).expect(200);
    expect((site.body.attachmentFields as any[]).map((f) => f.name)).toEqual([
      'Projeto antigo',
      'Pasta de fotos',
    ]);
    const activityOf = (stepId: string) =>
      (site.body.activities as any[]).find((x) => x.projectDeliverableId === stepId).id as string;
    const act1 = activityOf(step1.id);
    const act2 = activityOf(step2.id);

    // Whole site, under "Pasta de fotos".
    const shared = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId, fieldId: photos.id },
      'fotos.zip',
      Buffer.from('zip'),
    );
    expect(shared.status).toBe(200);
    // Only for the second task, under "Projeto antigo".
    const only2 = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId, activityId: act2, fieldId: oldProject.id },
      'antigo.pdf',
      Buffer.from('pdf'),
    );
    expect(only2.status).toBe(200);

    // Fields of another project are refused.
    const other = await createProject(ctx);
    const otherFields = await admin
      .put(`/projects/${other.id}/attachment-fields`)
      .send({ items: [{ label: 'Outro' }] });
    const bad = await http(ctx.app, ctx.admin).post('/files/uploads').send({
      purpose: 'INPUT_PACKAGE',
      siteId,
      fieldId: otherFields.body.attachmentFields[0].id,
      fileName: 'x.pdf',
      size: 3,
    });
    expect(bad.status).toBe(400);

    // Executor of task 1: the site-wide file only.
    const d1 = await http(ctx.app, a.session).get(`/activities/${act1}`).expect(200);
    expect((d1.body.inputPackage as any[]).map((f) => [f.originalName, f.field?.name])).toEqual([
      ['fotos.zip', 'Pasta de fotos'],
    ]);
    expect((await http(ctx.app, a.session).get(`/files/${only2.body.id}/download`)).status).toBe(
      404,
    );

    // Executor of task 2: both, the task one flagged as such.
    const d2 = await http(ctx.app, b.session).get(`/activities/${act2}`).expect(200);
    const names = (d2.body.inputPackage as any[]).map((f) => ({
      name: f.originalName,
      field: f.field?.name,
      task: f.activity?.id ?? null,
    }));
    expect(names).toEqual(
      expect.arrayContaining([
        { name: 'fotos.zip', field: 'Pasta de fotos', task: null },
        { name: 'antigo.pdf', field: 'Projeto antigo', task: act2 },
      ]),
    );
    expect((await http(ctx.app, b.session).get(`/files/${only2.body.id}/download`)).status).toBe(
      200,
    );
  });

  it('deliveries and attachments of a step reach the executors of the later steps, never the earlier ones', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    const rows = ['PRV001', 'PRV002'].map((code, i) => ({
      line: i + 2,
      clientCode: code,
      siteCode: code,
      uf: 'SP',
    }));
    await admin.post('/sites/import/commit').send({ projectId: project.id, rows });
    const cards = (await admin.get(`/activities?projectId=${project.id}`).expect(200)).body
      .items as any[];
    const task = (site: string, step: number) =>
      cards.find(
        (c) => c.site.siteCode === site && c.projectDeliverableId === project.pipeline[step].id,
      );
    const [first, second] = [task('PRV001', 0), task('PRV001', 1)];
    const siteIds = [first.site.id, task('PRV002', 0).site.id];
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds, action: 'PACKAGE_READY' })
      .expect(200);
    const people = await Promise.all(
      [1, 2, 3].map(async () => {
        const partner = await createPartner(ctx);
        const user = await userSession(ctx, UserRole.PARTNER, partner.id);
        return { id: partner.id, session: user.session, me: http(ctx.app, user.session) };
      }),
    );
    const [a, b, elsewhere] = people;
    for (const [partner, id] of [
      [a, first.id],
      [b, second.id],
      [elsewhere, task('PRV002', 1).id],
    ] as const)
      await admin
        .post('/activities/assign')
        .send({ projectId: project.id, activityIds: [id], partnerId: partner.id })
        .expect(200);

    await a.me
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'START', expectedState: 'TODO' })
      .expect(200);
    const upload = async (session: typeof a.session, target: Record<string, string>, n: string) => {
      const res = await uploadSmall(ctx, session, target, n, Buffer.from(n));
      expect(res.status).toBe(200);
      return res.body.id as string;
    };
    const siteId = first.site.id as string;
    const delivered = await upload(
      a.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'entrega.pdf',
    );
    const attached = await upload(
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId, activityId: first.id },
      'referencia.pdf',
    );
    const later = await upload(
      ctx.admin,
      { purpose: 'INPUT_PACKAGE', siteId, activityId: second.id },
      'do-ppi.pdf',
    );

    // The next step is still waiting, and its executor already has both files.
    const detail = (await b.me.get(`/activities/${second.id}`).expect(200)).body;
    expect(detail.state).toBe('BLOCKED');
    expect(
      (detail.previousFiles as any[]).map((f) => [f.id, f.kind, f.activity.id]).sort(),
    ).toEqual(
      [
        [delivered, 'SUBMISSION', first.id],
        [attached, 'INPUT_PACKAGE', first.id],
      ].sort(),
    );
    // Its own attachment stays in the task's list, not among the previous ones.
    expect((detail.inputPackage as any[]).map((f) => f.id)).toEqual([later]);
    for (const id of [delivered, attached]) await b.me.get(`/files/${id}/download`).expect(200);
    // Download only: removing stays with the task's own executor.
    await b.me.delete(`/files/${delivered}`).expect(404);

    // Never backwards, and never to another site.
    const own = (await a.me.get(`/activities/${first.id}`).expect(200)).body;
    expect(own.previousFiles).toEqual([]);
    await a.me.get(`/files/${later}/download`).expect(404);
    for (const id of [delivered, attached])
      await elsewhere.me.get(`/files/${id}/download`).expect(404);

    // A deleted file disappears from the next steps too.
    await admin.delete(`/files/${attached}`).expect(204);
    const after = (await b.me.get(`/activities/${second.id}`).expect(200)).body;
    expect((after.previousFiles as any[]).map((f) => f.id)).toEqual([delivered]);
  });

  it('premises: only admin uploads PDFs; listed for admin and PMO; partner refused; removable', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    const target = { purpose: 'PREMISES', projectId: project.id };

    const up = await uploadSmall(ctx, ctx.admin, target, 'premissas.pdf', Buffer.from('pdf'));
    expect(up.status).toBe(200);
    expect(up.body.kind).toBe('PREMISES');

    const list = await admin.get(`/projects/${project.id}/premises`).expect(200);
    expect((list.body as any[]).map((f) => f.originalName)).toEqual(['premissas.pdf']);
    const pmo = await userSession(ctx, UserRole.PMO);
    await http(ctx.app, pmo.session).get(`/projects/${project.id}/premises`).expect(200);
    await http(ctx.app, pmo.session).get(`/files/${up.body.id}/download`).expect(200);

    const bad = await admin
      .post('/files/uploads')
      .send({ ...target, fileName: 'premissas.xlsm', size: 3 });
    expect(bad.status).toBe(400);
    expect(bad.body.errorCode).toBe('FILE_TYPE_NOT_ALLOWED');

    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    expect(
      (
        await http(ctx.app, p.session)
          .post('/files/uploads')
          .send({ ...target, fileName: 'x.pdf', size: 3 })
      ).status,
    ).toBe(403);
    expect((await http(ctx.app, p.session).get(`/files/${up.body.id}/download`)).status).toBe(404);
    expect((await http(ctx.app, p.session).get(`/projects/${project.id}/premises`)).status).toBe(
      403,
    );

    await admin.delete(`/files/${up.body.id}`).expect(204);
    const after = await admin.get(`/projects/${project.id}/premises`).expect(200);
    expect(after.body).toEqual([]);
  });
});
