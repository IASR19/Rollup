import { randomUUID } from 'crypto';

import { UserRole } from '../src/common/types/cls-user';
import { ActivitiesService } from '../src/modules/activities/activities.service';
import { ActivityState, TransitionAction } from '../src/modules/pipeline/pipeline.rules';
import {
  allKeys,
  createPartner,
  createProject,
  http,
  Session,
  setupApp,
  teardown,
  TestContext,
  uploadSmall,
  userSession,
} from './helpers';

/** AI pre-review: request, single use, timeout read by the API, admin retry/waive, delivery gate. */
describe('AI pre-review (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  /**
   * A project with the AI pre-review on for the Pré-Solução (and premises, unless told otherwise),
   * one site assigned to a new executor, the Pré-Solução started by the executor.
   */
  async function scenario(prefix: string, opts: { premises?: boolean; typeId?: string } = {}) {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    const detail = await admin.get(`/projects/${project.id}`).expect(200);
    await admin
      .put(`/projects/${project.id}/pipeline`)
      .send({
        // `typeId`: a pipeline with that single document (born on when the type is analysed).
        items: opts.typeId
          ? [{ deliverableTypeId: opts.typeId, slaBusinessDays: 3 }]
          : (detail.body.pipeline as any[]).map((s, i) => ({
              deliverableTypeId: s.deliverableTypeId,
              slaBusinessDays: s.slaBusinessDays,
              ...(i === 0 && { aiReviewEnabled: true }),
            })),
      })
      .expect(200);
    if (opts.premises !== false) {
      const up = await uploadSmall(
        ctx,
        ctx.admin,
        { purpose: 'PREMISES', projectId: project.id },
        'premissas.pdf',
        Buffer.from('premissas'),
      );
      expect(up.status).toBe(200);
    }
    await admin
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [{ line: 2, clientCode: `${prefix}-1`, siteCode: `${prefix}001`, uf: 'SP' }],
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
    expect(first.deliverableCode).toBe(opts.typeId ? 'LAUDO' : 'PRE-SOLUCAO');
    const me = http(ctx.app, exec.session);
    await me
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'START', expectedState: 'TODO' })
      .expect(200);
    return { project, admin, exec, me, activityId: first.id, partner };
  }

  async function submit(session: Session, activityId: string, name: string) {
    const up = await uploadSmall(
      ctx,
      session,
      { purpose: 'SUBMISSION', activityId },
      name,
      Buffer.from(randomUUID()),
    );
    expect(up.status).toBe(200);
    return up.body.id as string;
  }

  const deliver = (as: ReturnType<typeof http>, id: string) =>
    as
      .post(`/activities/${id}/transitions`)
      .send({ action: 'DELIVER', expectedState: 'IN_PROGRESS' });

  async function addFinding(aiReviewId: unknown) {
    await ctx.ds.query(
      `INSERT INTO ai_review_findings (ai_review_id, position, severity, section, location, problem, suggestion)
       VALUES ($1, 0, 'IMPORTANT', 'Seção', 'aba Capa', 'Problema antigo.', 'Sugestão antiga.')`,
      [aiReviewId],
    );
    expect(await findingsOf(aiReviewId)).toHaveLength(1);
  }

  async function findingsOf(aiReviewId: unknown): Promise<any[]> {
    return ctx.ds.query(`SELECT id FROM ai_review_findings WHERE ai_review_id = $1`, [aiReviewId]);
  }

  async function rowsOf(activityId: string): Promise<any[]> {
    return ctx.ds.query(`SELECT * FROM ai_reviews WHERE activity_id = $1`, [activityId]);
  }

  it('blocks the first delivery until the pre-review is requested; one request per task', async () => {
    const { me, exec, activityId } = await scenario('REQ');
    await submit(exec.session, activityId, 'solucao.xlsm');

    const blocked = await deliver(me, activityId);
    expect(blocked.status).toBe(400);
    expect(blocked.body.errorCode).toBe('AI_REVIEW_REQUIRED');

    const before = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(before.body).toEqual({
      required: true,
      status: null,
      eligibleFileName: 'REQ001_PRE-SOLUCAO_REV00.xlsm',
    });
    const detail0 = await me.get(`/activities/${activityId}`).expect(200);
    expect(detail0.body.aiReview).toEqual({
      required: true,
      status: null,
      errorCode: null,
      stale: false,
      deliveryNote: null,
    });
    // Listed (the page shows it disabled with the explanation), but refused by the server.
    expect(detail0.body.actions).toContain('DELIVER');

    const first = await me.post(`/activities/${activityId}/ai-review`).send({});
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({
      required: true,
      status: 'QUEUED',
      errorCode: null,
      fileName: 'REQ001_PRE-SOLUCAO_REV00.xlsm',
      eligibleFileName: 'REQ001_PRE-SOLUCAO_REV00.xlsm',
      autoDelivered: false,
      scopePartial: false,
      findings: [],
    });
    const again = await me.post(`/activities/${activityId}/ai-review`).send({});
    expect(again.status).toBe(409);
    expect(again.body.errorCode).toBe('AI_REVIEW_ALREADY_USED');

    // Still waiting for the analysis: the delivery stays blocked.
    expect((await deliver(me, activityId)).body.errorCode).toBe('AI_REVIEW_REQUIRED');
    const detail = await me.get(`/activities/${activityId}`).expect(200);
    expect(detail.body.aiReview).toEqual({
      required: true,
      status: 'QUEUED',
      errorCode: null,
      stale: false,
      deliveryNote: null,
    });
    expect(detail.body.actions).toContain('DELIVER');

    const audits = await ctx.ds.query(
      `SELECT action FROM audit_logs WHERE entity_id = $1 AND action LIKE 'ai_review.%'`,
      [activityId],
    );
    expect(audits.map((a: any) => a.action)).toEqual(['ai_review.request']);
  });

  it('two requests at the same time: exactly one 201 and one row', async () => {
    const { me, exec, activityId } = await scenario('PAR');
    await submit(exec.session, activityId, 'solucao.xlsx');
    const results = await Promise.all([
      me.post(`/activities/${activityId}/ai-review`).send({}),
      me.post(`/activities/${activityId}/ai-review`).send({}),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.errorCode).toBe('AI_REVIEW_ALREADY_USED');
    expect(await rowsOf(activityId)).toHaveLength(1);
  });

  it('needs a file with an analysed extension (.xlsm/.xlsx for the Pré-Solução)', async () => {
    const { me, exec, activityId } = await scenario('EXT');
    await submit(exec.session, activityId, 'solucao.pdf');
    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body).toEqual({ required: true, status: null, eligibleFileName: null });
    const res = await me.post(`/activities/${activityId}/ai-review`).send({});
    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('AI_REVIEW_FILE_MISSING');
    expect(res.body.message).toContain('.xlsm ou .xlsx');
    expect(await rowsOf(activityId)).toHaveLength(0);
  });

  /** A new activity type analysed by the AI (the AI fields come in through SQL until the catalog form). */
  async function laudoType() {
    const created = await http(ctx.app, ctx.admin)
      .post('/catalog/deliverable-types')
      .send({ code: 'LAUDO', name: 'Laudo' })
      .expect(201);
    await ctx.ds.query(
      `UPDATE deliverable_types SET ai_review_capable = true, ai_file_extensions = '{pdf}',
              ai_document_description = 'Laudo técnico em PDF.' WHERE id = $1`,
      [created.body.id],
    );
    return created.body.id as string;
  }

  it('a new capable activity type (LAUDO, pdf) goes through the pre-review', async () => {
    const typeId = await laudoType();
    const { me, exec, activityId } = await scenario('LAU', { typeId });
    await submit(exec.session, activityId, 'laudo.pdf');
    const blocked = await deliver(me, activityId);
    expect(blocked.status).toBe(400);
    expect(blocked.body.errorCode).toBe('AI_REVIEW_REQUIRED');
    const res = await me.post(`/activities/${activityId}/ai-review`).send({});
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ required: true, status: 'QUEUED' });
  });

  it('the review records the executor and the company at request time', async () => {
    const { me, exec, activityId, partner } = await scenario('SNP');
    const [a, b] = await Promise.all(
      ['A', 'B'].map(async (n) => {
        const rows = await ctx.ds.query(`INSERT INTO companies (name) VALUES ($1) RETURNING id`, [
          `Empresa SNP ${n}`,
        ]);
        return rows[0].id as string;
      }),
    );
    await ctx.ds.query(`UPDATE partners SET company_id = $2 WHERE id = $1`, [partner.id, a]);
    await submit(exec.session, activityId, 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    const [row] = await rowsOf(activityId);
    expect(row.partner_id).toBe(partner.id);
    expect(row.company_id).toBe(a);
    // Moving the executor to another company afterwards does not change the row.
    await ctx.ds.query(`UPDATE partners SET company_id = $2 WHERE id = $1`, [partner.id, b]);
    const [after] = await rowsOf(activityId);
    expect(after.company_id).toBe(a);
    expect(after.partner_id).toBe(partner.id);
  });

  it('a project without premises does not require the pre-review', async () => {
    const { me, exec, activityId } = await scenario('NOP', { premises: false });
    await submit(exec.session, activityId, 'solucao.xlsm');
    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body).toMatchObject({ required: false, status: null });
    const res = await me.post(`/activities/${activityId}/ai-review`).send({});
    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('AI_REVIEW_NOT_REQUIRED');
    await deliver(me, activityId).expect(200);
  });

  it('DONE lets the delivery through; after a rejection (REV01) no new analysis is needed', async () => {
    const { project, admin, me, exec, activityId } = await scenario('DON');
    await submit(exec.session, activityId, 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    await ctx.ds.query(
      `UPDATE ai_reviews SET status = 'DONE', finished_at = now() WHERE activity_id = $1`,
      [activityId],
    );
    const delivered = await deliver(me, activityId);
    expect(delivered.status).toBe(200);
    expect(delivered.body.activity.aiReview).toEqual({
      required: false,
      status: 'DONE',
      errorCode: null,
      stale: false,
      deliveryNote: null,
    });

    const categoryId = (await admin.get(`/projects/${project.id}`)).body.rejectionCategories[0].id;
    await admin
      .post(`/activities/${activityId}/transitions`)
      .send({
        action: 'REJECT',
        expectedState: 'DELIVERED',
        rejectionCategoryId: categoryId,
        reason: 'Corrigir a placa.',
      })
      .expect(200);
    await submit(exec.session, activityId, 'solucao-rev01.xlsm');
    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body).toMatchObject({ required: false, status: 'DONE' });
    await deliver(me, activityId).expect(200);
    expect(await rowsOf(activityId)).toHaveLength(1);
  });

  it('after a recall, swapping the analysed file asks for the pre-review again (same row)', async () => {
    const { admin, me, exec, activityId } = await scenario('RCL');
    const analysed = await submit(exec.session, activityId, 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    await ctx.ds.query(
      `UPDATE ai_reviews SET status = 'DONE', finished_at = now() WHERE activity_id = $1`,
      [activityId],
    );
    const recall = () =>
      me
        .post(`/activities/${activityId}/transitions`)
        .send({ action: 'RECALL', expectedState: 'DELIVERED' })
        .expect(200);
    await deliver(me, activityId).expect(200);

    // Recalled, the analysed file kept (another kind of file added): delivers without a new analysis.
    await recall();
    await submit(exec.session, activityId, 'memorial.pdf');
    await deliver(me, activityId).expect(200);

    // Recalled, the analysed file removed and another one uploaded: the gate asks again.
    await recall();
    await me.delete(`/files/${analysed}`).expect(204);
    const swapped = await submit(exec.session, activityId, 'solucao-corrigida.xlsm');
    const blocked = await deliver(me, activityId);
    expect(blocked.status).toBe(400);
    expect(blocked.body).toMatchObject({ errorCode: 'AI_REVIEW_REQUIRED' });
    expect(blocked.body.message).toContain('trocou o arquivo analisado');
    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body).toMatchObject({ required: true, status: 'DONE', stale: true });
    expect((await me.get(`/activities/${activityId}`)).body.aiReview).toMatchObject({
      required: true,
      stale: true,
    });

    // Asked again on the same row, for the new file.
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    const rows = await rowsOf(activityId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'QUEUED', file_id: swapped });
    expect((await deliver(me, activityId)).body.errorCode).toBe('AI_REVIEW_REQUIRED');
    await ctx.ds.query(
      `UPDATE ai_reviews SET status = 'DONE', finished_at = now() WHERE activity_id = $1`,
      [activityId],
    );
    await deliver(me, activityId).expect(200);

    // Stale again: the admin may release it without a new analysis.
    await recall();
    await submit(exec.session, activityId, 'solucao-v3.xlsm');
    await admin
      .post(`/activities/${activityId}/ai-review/waive`)
      .send({ reason: 'Ajuste pequeno, conferido pela equipe.' })
      .expect(200);
    await deliver(me, activityId).expect(200);
  });

  it('a stuck analysis times out on read; only the admin retries or waives (with a reason)', async () => {
    const { admin, me, exec, activityId } = await scenario('TMO');
    await submit(exec.session, activityId, 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    await ctx.ds.query(
      `UPDATE ai_reviews SET requested_at = now() - interval '31 minutes', status = 'PROCESSING'
        WHERE activity_id = $1`,
      [activityId],
    );
    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body).toMatchObject({ status: 'FAILED', errorCode: 'TIMEOUT' });
    const bell = await admin.get('/notifications').expect(200);
    const failed = (bell.body.items as any[]).filter((n) => n.kind === 'AI_REVIEW_FAILED');
    expect(failed).toHaveLength(1);
    expect(failed[0].body).toContain('TMO001 · Pré-Solução (REV00)');
    // A second read does not fail it (nor notify) again.
    await me.get(`/activities/${activityId}/ai-review`).expect(200);
    const bell2 = await admin.get('/notifications').expect(200);
    expect((bell2.body.items as any[]).filter((n) => n.kind === 'AI_REVIEW_FAILED')).toHaveLength(
      1,
    );
    const blocked = await deliver(me, activityId);
    expect(blocked.body.errorCode).toBe('AI_REVIEW_REQUIRED');

    expect((await me.post(`/activities/${activityId}/ai-review/retry`).send({})).status).toBe(403);
    expect(
      (await me.post(`/activities/${activityId}/ai-review/waive`).send({ reason: 'Liberar' }))
        .status,
    ).toBe(403);
    // The executor cannot spend a failure that is not about the file.
    expect((await me.post(`/activities/${activityId}/ai-review`).send({})).status).toBe(409);

    const [stale] = await rowsOf(activityId);
    await addFinding(stale.id);
    await ctx.ds.query(`UPDATE ai_reviews SET summary = 'Resumo antigo' WHERE id = $1`, [stale.id]);
    const retried = await admin.post(`/activities/${activityId}/ai-review/retry`).send({});
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({ status: 'QUEUED', errorCode: null });
    expect(retried.body.findings).toBeUndefined();
    const [row] = await rowsOf(activityId);
    expect(row.attempts).toBe(0);
    expect(row.summary).toBeNull();
    expect(await findingsOf(row.id)).toHaveLength(0);
    // Back in the queue with a fresh clock: not failed again by the next read.
    expect((await me.get(`/activities/${activityId}/ai-review`)).body.status).toBe('QUEUED');
    // Retry only from FAILED.
    expect((await admin.post(`/activities/${activityId}/ai-review/retry`).send({})).status).toBe(
      400,
    );

    const noReason = await admin.post(`/activities/${activityId}/ai-review/waive`).send({});
    expect(noReason.status).toBe(400);
    expect(noReason.body.errorCode).toBe('VALIDATION_FAILED');
    const short = await admin
      .post(`/activities/${activityId}/ai-review/waive`)
      .send({ reason: '  a ' });
    expect(short.status).toBe(400);
    const waived = await admin
      .post(`/activities/${activityId}/ai-review/waive`)
      .send({ reason: '  Serviço de análise fora do ar.  ' });
    expect(waived.status).toBe(200);
    expect(waived.body.status).toBe('WAIVED');
    const [after] = await rowsOf(activityId);
    expect(after.waived_reason).toBe('Serviço de análise fora do ar.');
    // Nothing more to do on a waived review.
    expect(
      (await admin.post(`/activities/${activityId}/ai-review/waive`).send({ reason: 'De novo' }))
        .status,
    ).toBe(400);
    await deliver(me, activityId).expect(200);

    const audits = await ctx.ds.query(
      `SELECT action, data FROM audit_logs WHERE entity_id = $1 AND action LIKE 'ai_review.%'
        ORDER BY created_at`,
      [activityId],
    );
    expect(audits.map((a: any) => a.action)).toEqual([
      'ai_review.request',
      'ai_review.timeout',
      'ai_review.retry',
      'ai_review.waive',
    ]);
    expect(audits[1].data).toMatchObject({ aiReviewId: stale.id, errorCode: 'TIMEOUT' });
    expect(audits[3].data.reason).toBe('Serviço de análise fora do ar.');
  });

  it('retry is refused when the task no longer needs the review or is no longer open', async () => {
    const { project, admin, me, exec, activityId } = await scenario('RNR');
    await submit(exec.session, activityId, 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    await ctx.ds.query(
      `UPDATE ai_reviews SET status = 'FAILED', error_code = 'AI_ERROR', finished_at = now()
        WHERE activity_id = $1`,
      [activityId],
    );
    const toggle = async (on: boolean) => {
      const detail = await admin.get(`/projects/${project.id}`).expect(200);
      await admin
        .put(`/projects/${project.id}/pipeline`)
        .send({
          items: (detail.body.pipeline as any[]).map((s, i) => ({
            deliverableTypeId: s.deliverableTypeId,
            slaBusinessDays: s.slaBusinessDays,
            ...(i === 0 && { aiReviewEnabled: on }),
          })),
        })
        .expect(200);
    };

    // The admin turned the pre-review off for the document: nothing waits for it any more.
    await toggle(false);
    const off = await admin.post(`/activities/${activityId}/ai-review/retry`).send({});
    expect(off.status).toBe(400);
    expect(off.body.errorCode).toBe('AI_REVIEW_NOT_REQUIRED');

    // On again, but the step left the flow (not applicable): not open.
    await toggle(true);
    await ctx.ds.query(`UPDATE activities SET state = 'NOT_APPLICABLE' WHERE id = $1`, [
      activityId,
    ]);
    const closed = await admin.post(`/activities/${activityId}/ai-review/retry`).send({});
    expect(closed.status).toBe(400);
    expect(closed.body.errorCode).toBe('TRANSITION_NOT_ALLOWED');
    const [still] = await rowsOf(activityId);
    expect(still).toMatchObject({ status: 'FAILED', error_code: 'AI_ERROR' });

    // Open and required again: the retry goes through.
    await ctx.ds.query(`UPDATE activities SET state = 'IN_PROGRESS' WHERE id = $1`, [activityId]);
    const ok = await admin.post(`/activities/${activityId}/ai-review/retry`).send({});
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('QUEUED');
  });

  it('the first premises turn the pre-review on for Pré-Solução and PPI; later ones keep it off', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    const flags = async () =>
      ((await admin.get(`/projects/${project.id}`).expect(200)).body.pipeline as any[]).map((s) => [
        s.code,
        s.aiReviewEnabled,
      ]);
    const setAll = async (on: boolean) => {
      const detail = await admin.get(`/projects/${project.id}`).expect(200);
      await admin
        .put(`/projects/${project.id}/pipeline`)
        .send({
          items: (detail.body.pipeline as any[]).map((s) => ({
            deliverableTypeId: s.deliverableTypeId,
            slaBusinessDays: s.slaBusinessDays,
            aiReviewEnabled: on,
          })),
        })
        .expect(200);
    };
    const premises = async (name: string) => {
      const up = await uploadSmall(
        ctx,
        ctx.admin,
        { purpose: 'PREMISES', projectId: project.id },
        name,
        Buffer.from('%PDF-1.4 premissas'),
      );
      expect(up.status).toBe(200);
    };

    // New Pré-Solução/PPI items are born on; the admin turns them off before any premises.
    expect(await flags()).toEqual([
      ['PRE-SOLUCAO', true],
      ['PPI', true],
    ]);
    await setAll(false);
    expect(await flags()).toEqual([
      ['PRE-SOLUCAO', false],
      ['PPI', false],
    ]);

    // The first premises turn them on (same transaction as the upload completion).
    await premises('premissas-1.pdf');
    expect(await flags()).toEqual([
      ['PRE-SOLUCAO', true],
      ['PPI', true],
    ]);
    const [audit] = await ctx.ds.query(
      `SELECT data FROM audit_logs WHERE action = 'file.upload' AND data->>'projectId' = $1`,
      [project.id],
    );
    expect(audit.data).toMatchObject({ kind: 'PREMISES', aiReviewTurnedOn: 2 });

    // The admin turns them off again: a second premises file keeps the choice.
    await setAll(false);
    await premises('premissas-2.pdf');
    expect(await flags()).toEqual([
      ['PRE-SOLUCAO', false],
      ['PPI', false],
    ]);
  });

  it('an unreadable file: the executor uploads another one and the same row is requested again', async () => {
    const { me, exec, activityId } = await scenario('UNR');
    const firstFile = await submit(exec.session, activityId, 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    const [row] = await rowsOf(activityId);
    expect(row.file_id).toBe(firstFile);
    await ctx.ds.query(
      `UPDATE ai_reviews SET status = 'FAILED', error_code = 'FILE_UNREADABLE', attempts = 3,
              finished_at = now() WHERE id = $1`,
      [row.id],
    );
    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body).toMatchObject({ status: 'FAILED', errorCode: 'FILE_UNREADABLE' });

    await addFinding(row.id);
    const newFile = await submit(exec.session, activityId, 'solucao-corrigida.xlsm');
    const again = await me.post(`/activities/${activityId}/ai-review`).send({});
    expect(again.status).toBe(201);
    expect(again.body).toMatchObject({
      status: 'QUEUED',
      errorCode: null,
      finishedAt: null,
      fileName: 'UNR001_PRE-SOLUCAO_REV00_2.xlsm',
    });
    const rows = await rowsOf(activityId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: row.id, attempts: 0, file_id: newFile, status: 'QUEUED' });
    expect(await findingsOf(row.id)).toHaveLength(0);
  });

  it('asking again without a note keeps the one already written, but never for another executor', async () => {
    const { admin, me, exec, activityId } = await scenario('NTE');
    const unreadable = () =>
      ctx.ds.query(
        `UPDATE ai_reviews SET status = 'FAILED', error_code = 'FILE_UNREADABLE', finished_at = now()
          WHERE activity_id = $1`,
        [activityId],
      );
    const ask = (as: ReturnType<typeof http>, body: object) =>
      as.post(`/activities/${activityId}/ai-review`).send(body).expect(201);
    const noteOf = async () => (await rowsOf(activityId))[0].delivery_note;

    await submit(exec.session, activityId, 'solucao.xlsm');
    await ask(me, { note: 'Falta a foto.' });
    await unreadable();
    await ask(me, {});
    expect(await noteOf()).toBe('Falta a foto.');

    // A tab still open on the previous screen may send another one: it wins.
    await unreadable();
    await ask(me, { note: 'A foto chegou.' });
    expect(await noteOf()).toBe('A foto chegou.');

    const other = await createPartner(ctx);
    await ctx.ds.query(`UPDATE activities SET partner_id = $2 WHERE id = $1`, [
      activityId,
      other.id,
    ]);
    await unreadable();
    await ask(admin, {});
    expect(await noteOf()).toBeNull();
  });

  it('isolation: another company gets 404; admin and PMO never receive the findings', async () => {
    const { admin, me, exec, activityId } = await scenario('ISO');
    await submit(exec.session, activityId, 'solucao.xlsm');
    const other = await userSession(ctx, UserRole.PARTNER, (await createPartner(ctx)).id);
    const stranger = http(ctx.app, other.session);
    expect((await stranger.get(`/activities/${activityId}/ai-review`)).status).toBe(404);
    expect((await stranger.post(`/activities/${activityId}/ai-review`).send({})).status).toBe(404);
    expect(await rowsOf(activityId)).toHaveLength(0);

    const pmo = http(ctx.app, (await userSession(ctx, UserRole.PMO)).session);
    expect((await pmo.post(`/activities/${activityId}/ai-review`).send({})).status).toBe(403);

    // The admin may request on the executor's behalf.
    await admin.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    const [row] = await rowsOf(activityId);
    await ctx.ds.query(
      `UPDATE ai_reviews SET status = 'DONE', finished_at = now(), summary = 'Resumo sigiloso' WHERE id = $1`,
      [row.id],
    );
    await ctx.ds.query(
      `INSERT INTO ai_review_findings (ai_review_id, position, severity, section, location, problem, premise, suggestion)
       VALUES ($1, 1, 'IMPORTANT', '2. Solução BBU', 'aba DIAGRAMA DE RF E BBU', 'Placa UBBPg2.', 'N3500 usa UBBPg3b.', 'Trocar a placa.'),
              ($1, 0, 'RECOMMENDED', 'Escopo da tarefa', 'aba Capa', 'Sigla diferente.', NULL, 'Conferir a sigla.')`,
      [row.id],
    );

    const own = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(own.body).toMatchObject({ status: 'DONE', summary: 'Resumo sigiloso' });
    expect(own.body.findings).toEqual([
      {
        severity: 'RECOMMENDED',
        section: 'Escopo da tarefa',
        location: 'aba Capa',
        problem: 'Sigla diferente.',
        premise: null,
        suggestion: 'Conferir a sigla.',
      },
      {
        severity: 'IMPORTANT',
        section: '2. Solução BBU',
        location: 'aba DIAGRAMA DE RF E BBU',
        problem: 'Placa UBBPg2.',
        premise: 'N3500 usa UBBPg3b.',
        suggestion: 'Trocar a placa.',
      },
    ]);

    for (const as of [admin, pmo]) {
      const res = await as.get(`/activities/${activityId}/ai-review`).expect(200);
      expect(res.body).toMatchObject({ required: true, status: 'DONE' });
      const keys = allKeys(res.body);
      expect(keys.has('findings')).toBe(false);
      expect(keys.has('summary')).toBe(false);
      expect(JSON.stringify(res.body)).not.toContain('UBBPg');
    }
  });

  it('the admin waives a task that never had a request: the row is created as WAIVED', async () => {
    const { admin, me, exec, activityId } = await scenario('WAV');
    await submit(exec.session, activityId, 'solucao.xlsm');
    const res = await admin
      .post(`/activities/${activityId}/ai-review/waive`)
      .send({ reason: 'Documento já revisado pelo cliente.' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'WAIVED', fileName: 'WAV001_PRE-SOLUCAO_REV00.xlsm' });
    const rows = await rowsOf(activityId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: 'WAIVED',
      waived_reason: 'Documento já revisado pelo cliente.',
    });
    // The executor cannot request after the waiver.
    expect((await me.post(`/activities/${activityId}/ai-review`).send({})).status).toBe(409);

    // A delivery made by the system on the executor's behalf is marked in the history.
    const partnerId = (await me.get(`/activities/${activityId}`)).body.partner.id as string;
    await ctx.app
      .get(ActivitiesService)
      .transition(
        activityId,
        { action: TransitionAction.DELIVER, expectedState: ActivityState.IN_PROGRESS },
        { id: exec.id, email: exec.email, name: 'Executor', role: UserRole.PARTNER, partnerId },
        { source: 'AI_REVIEW' },
      );
    const [event] = await ctx.ds.query(
      `SELECT data FROM activity_events WHERE activity_id = $1 AND action = 'DELIVER'`,
      [activityId],
    );
    expect(event.data).toEqual({ source: 'AI_REVIEW' });
  });
});
