import { randomUUID } from 'crypto';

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

/** Catalog: per-type AI pre-review capability and its effect on the projects. */
describe('Catalog AI capability (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  const types = async () =>
    (await http(ctx.app, ctx.admin).get('/catalog/deliverable-types').expect(200)).body
      .items as any[];
  const typeOf = async (code: string) => (await types()).find((t) => t.code === code);

  /** A project with a single item of the type, N sites imported, premises optionally uploaded. */
  async function projectWith(typeId: string, opts: { premises: boolean; sites?: number }) {
    const admin = http(ctx.app, ctx.admin);
    const project = await createProject(ctx);
    await admin
      .put(`/projects/${project.id}/pipeline`)
      .send({ items: [{ deliverableTypeId: typeId, slaBusinessDays: 3 }] })
      .expect(200);
    if (opts.premises) {
      const up = await uploadSmall(
        ctx,
        ctx.admin,
        { purpose: 'PREMISES', projectId: project.id },
        'premissas.pdf',
        Buffer.from('premissas'),
      );
      expect(up.status).toBe(200);
    }
    const n = opts.sites ?? 0;
    if (n) {
      const prefix = randomUUID().slice(0, 4).toUpperCase();
      await admin
        .post('/sites/import/commit')
        .send({
          projectId: project.id,
          rows: Array.from({ length: n }, (_, i) => ({
            line: i + 2,
            clientCode: `${prefix}-${i}`,
            siteCode: `${prefix}00${i}`,
            uf: 'SP',
          })),
        })
        .expect(200);
    }
    return project;
  }

  const flagOf = async (projectId: string) =>
    (await http(ctx.app, ctx.admin).get(`/projects/${projectId}`).expect(200)).body.pipeline[0]
      .aiReviewEnabled as boolean;

  it('a capable type needs an extension and a description', async () => {
    const admin = http(ctx.app, ctx.admin);
    const created = await admin
      .post('/catalog/deliverable-types')
      .send({ code: 'LAUDO', name: 'Laudo' })
      .expect(201);
    expect(created.body).toMatchObject({ aiReviewCapable: false, aiFileExtensions: [] });
    const laudo = await typeOf('LAUDO');
    const res = await admin
      .patch(`/catalog/deliverable-types/${laudo.id}`)
      .send({ aiReviewCapable: true });
    expect(res.status).toBe(400);
    expect(res.body.fieldErrors ?? res.body.details?.fieldErrors).toMatchObject({
      aiFileExtensions: ['Escolha ao menos uma extensão.'],
      aiDocumentDescription: ['Explique o documento para a IA.'],
    });
    const onlyExt = await admin
      .patch(`/catalog/deliverable-types/${laudo.id}`)
      .send({ aiReviewCapable: true, aiFileExtensions: ['pdf'] });
    expect(onlyExt.status).toBe(400);
    expect(JSON.stringify(onlyExt.body)).toContain('Explique o documento para a IA.');
    expect(JSON.stringify(onlyExt.body)).not.toContain('Escolha ao menos');
    // Invalid values never reach the database.
    await admin
      .patch(`/catalog/deliverable-types/${laudo.id}`)
      .send({ aiFileExtensions: ['exe'] })
      .expect(400);
    expect((await typeOf('LAUDO')).aiReviewCapable).toBe(false);
  });

  it('turning a type on enables it in projects with premises only; ai-impact counts them', async () => {
    const laudo = await typeOf('LAUDO');
    expect(laudo).toMatchObject({
      aiReviewCapable: false,
      aiFileExtensions: [],
      aiReportSheets: [],
      aiDocumentDescription: null,
    });
    const withPremises = await projectWith(laudo.id, { premises: true, sites: 2 });
    const without = await projectWith(laudo.id, { premises: false, sites: 1 });
    expect(await flagOf(withPremises.id)).toBe(false);

    const admin = http(ctx.app, ctx.admin);
    const open: { n: string }[] = await ctx.ds.query(
      `SELECT count(*)::int AS n FROM activities a
         JOIN project_deliverables pd ON pd.id = a.project_deliverable_id
        WHERE pd.deliverable_type_id = $1 AND pd.project_id = $2 AND a.deleted_at IS NULL
          AND a.first_delivered_at IS NULL AND a.state NOT IN ('NOT_APPLICABLE','PRE_COMPLETED')`,
      [laudo.id, withPremises.id],
    );
    expect(open[0].n).toBeGreaterThan(0);
    const impact = await admin.get(`/catalog/deliverable-types/${laudo.id}/ai-impact`).expect(200);
    expect(impact.body).toEqual({ projects: 1, openTasks: open[0].n });

    const patched = await admin
      .patch(`/catalog/deliverable-types/${laudo.id}`)
      .send({
        aiReviewCapable: true,
        aiFileExtensions: ['xlsx', 'pdf'],
        aiReportSheets: ['Capa', 'Dados*'],
        aiDocumentDescription: '  Laudo do site.  ',
      })
      .expect(200);
    expect(patched.body).toMatchObject({
      aiReviewCapable: true,
      aiFileExtensions: ['xlsx', 'pdf'],
      aiReportSheets: ['Capa', 'Dados*'],
      aiDocumentDescription: 'Laudo do site.',
    });
    expect(await flagOf(withPremises.id)).toBe(true);
    expect(await flagOf(without.id)).toBe(false);
    const [audit] = await ctx.ds.query(
      `SELECT data FROM audit_logs WHERE action = 'deliverable_type.update' AND entity_id = $1
        ORDER BY created_at DESC LIMIT 1`,
      [laudo.id],
    );
    expect(audit.data.aiProjectsChanged).toBe(1);
  });

  it('turning a type off disables it in every project and keeps the analyses', async () => {
    const laudo = await typeOf('LAUDO');
    expect(laudo.aiReviewCapable).toBe(true);
    const a = await projectWith(laudo.id, { premises: true });
    const b = await projectWith(laudo.id, { premises: false });
    await ctx.ds.query(
      `UPDATE project_deliverables SET ai_review_enabled = true WHERE project_id = $1`,
      [b.id],
    );
    expect(await flagOf(a.id)).toBe(true);
    await http(ctx.app, ctx.admin)
      .patch(`/catalog/deliverable-types/${laudo.id}`)
      .send({ aiReviewCapable: false })
      .expect(200);
    expect(await flagOf(a.id)).toBe(false);
    expect(await flagOf(b.id)).toBe(false);
    const left = await ctx.ds.query(
      `SELECT count(*)::int AS n FROM project_deliverables
        WHERE deliverable_type_id = $1 AND ai_review_enabled`,
      [laudo.id],
    );
    expect(left[0].n).toBe(0);
  });

  it('focus 4: turning the type off lets the delivery pass and keeps the QUEUED row', async () => {
    const admin = http(ctx.app, ctx.admin);
    const project = await createProject(ctx);
    const detail = await admin.get(`/projects/${project.id}`).expect(200);
    await admin
      .put(`/projects/${project.id}/pipeline`)
      .send({
        items: (detail.body.pipeline as any[]).map((s, i) => ({
          deliverableTypeId: s.deliverableTypeId,
          slaBusinessDays: s.slaBusinessDays,
          ...(i === 0 && { aiReviewEnabled: true }),
        })),
      })
      .expect(200);
    await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'PREMISES', projectId: project.id },
      'premissas.pdf',
      Buffer.from('premissas'),
    ).then((r) => expect(r.status).toBe(200));
    await admin
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [{ line: 2, clientCode: 'CAT-1', siteCode: 'CAT001', uf: 'SP' }],
      })
      .expect(200);
    const [siteId] = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const partner = await createPartner(ctx);
    const exec = await userSession(ctx, UserRole.PARTNER, partner.id);
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: [siteId],
      action: 'ASSIGN_PARTNER',
      partnerId: partner.id,
    });
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: [siteId], action: 'PACKAGE_READY' });
    const site = await admin.get(`/sites/${siteId}`).expect(200);
    const [first] = site.body.activities as { id: string; deliverableCode: string }[];
    expect(first.deliverableCode).toBe('PRE-SOLUCAO');
    const me = http(ctx.app, exec.session);
    await me
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'START', expectedState: 'TODO' })
      .expect(200);
    await uploadSmall(
      ctx,
      exec.session,
      { purpose: 'SUBMISSION', activityId: first.id },
      'solucao.xlsm',
      Buffer.from(randomUUID()),
    ).then((r) => expect(r.status).toBe(200));
    await me.post(`/activities/${first.id}/ai-review`).send({}).expect(201);

    const deliver = () =>
      me
        .post(`/activities/${first.id}/transitions`)
        .send({ action: 'DELIVER', expectedState: 'IN_PROGRESS' });
    expect((await deliver()).body.errorCode).toBe('AI_REVIEW_REQUIRED');

    const pre = await typeOf('PRE-SOLUCAO');
    await admin
      .patch(`/catalog/deliverable-types/${pre.id}`)
      .send({ aiReviewCapable: false })
      .expect(200);
    expect((await deliver()).status).toBe(200);
    const rows = await ctx.ds.query(`SELECT status FROM ai_reviews WHERE activity_id = $1`, [
      first.id,
    ]);
    expect(rows).toEqual([{ status: 'QUEUED' }]);
    // Restore the capability for the rest of the suite.
    await admin
      .patch(`/catalog/deliverable-types/${pre.id}`)
      .send({ aiReviewCapable: true })
      .expect(200);
  });

  it('PMO reads the new fields but cannot change the type or read the impact', async () => {
    const pmo = await userSession(ctx, UserRole.PMO);
    const as = http(ctx.app, pmo.session);
    const pre = await typeOf('PRE-SOLUCAO');
    const list = await as.get('/catalog/deliverable-types').expect(200);
    expect(list.body.items.find((t: any) => t.code === 'PRE-SOLUCAO')).toMatchObject({
      aiReviewCapable: true,
      aiFileExtensions: ['xlsm', 'xlsx'],
      aiDocumentDescription: 'Planilha de pré-solução do site.',
    });
    expect(
      (await as.patch(`/catalog/deliverable-types/${pre.id}`).send({ aiReviewCapable: false }))
        .status,
    ).toBe(403);
    expect((await as.get(`/catalog/deliverable-types/${pre.id}/ai-impact`)).status).toBe(403);
    expect((await typeOf('PRE-SOLUCAO')).aiReviewCapable).toBe(true);
  });
});
