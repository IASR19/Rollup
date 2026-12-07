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
});
