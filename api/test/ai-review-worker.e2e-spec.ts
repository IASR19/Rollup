// Fakes only: the analysis service never calls the real AI nor LibreOffice in the tests.
process.env.AI_REVIEW_DRIVER = 'fake';
process.env.REPORT_CONVERTER = 'fake';

import Anthropic from '@anthropic-ai/sdk';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { DataSource, QueryFailedError } from 'typeorm';

import { UserRole } from '../src/common/types/cls-user';
import { normalizeTopicName } from '../src/modules/ai-admin/ai-admin.rules';
import { topTopicNames } from '../src/modules/ai-reviews/ai-topics';
import { AuditService } from '../src/modules/audit/audit.service';
import { STORAGE_DRIVER, StorageDriver } from '../src/modules/files/storage/storage.driver';
import { AiReviewError, FakeAiClient, ReviewResult } from '../src/worker/ai-client';
import { AI_CLIENT, AiReviewProcessor, REPORT_CONVERTER } from '../src/worker/ai-review.processor';
import { FakeConverter, FileUnreadableError } from '../src/worker/report-converter';
import { WorkerModule } from '../src/worker/worker.module';
import {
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

/** Analysis service: queue, processing, retries, automatic delivery with zero suggestions. */
describe('AI pre-review worker (e2e)', () => {
  let ctx: TestContext;
  let worker: TestingModule;
  let processor: AiReviewProcessor;
  let ai: FakeAiClient;
  let converter: FakeConverter;

  beforeAll(async () => {
    ctx = await setupApp();
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    worker.useLogger(false);
    await worker.init();
    processor = worker.get(AiReviewProcessor);
    ai = worker.get(AI_CLIENT);
    converter = worker.get(REPORT_CONVERTER);
  });

  afterAll(async () => {
    await worker?.close();
    await teardown(ctx);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    ai.failures = 0;
  });

  it('uses the fake AI client and the fake converter', () => {
    expect(ai).toBeInstanceOf(FakeAiClient);
    expect(converter).toBeInstanceOf(FakeConverter);
  });

  /**
   * A project with the AI pre-review on for the Pré-Solução and premises uploaded, one site
   * assigned to a new executor, the Pré-Solução started and the file `fileName` uploaded.
   */
  async function scenario(
    prefix: string,
    fileName: string,
    projectOverrides: Record<string, unknown> = {},
  ) {
    const project = await createProject(ctx, projectOverrides);
    const admin = http(ctx.app, ctx.admin);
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
    const premises = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'PREMISES', projectId: project.id },
      'premissas.pdf',
      Buffer.from('%PDF-1.4 premissas'),
    );
    expect(premises.status).toBe(200);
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
    expect(first.deliverableCode).toBe('PRE-SOLUCAO');
    const me = http(ctx.app, exec.session);
    await me
      .post(`/activities/${first.id}/transitions`)
      .send({ action: 'START', expectedState: 'TODO' })
      .expect(200);
    const fileId = await submit(exec.session, first.id, fileName);
    return {
      project,
      admin,
      exec,
      me,
      activityId: first.id,
      fileId,
      premisesId: premises.body.id as string,
    };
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

  async function reviewOf(activityId: string): Promise<any> {
    const [row] = await ctx.ds.query(`SELECT * FROM ai_reviews WHERE activity_id = $1`, [
      activityId,
    ]);
    return row;
  }

  async function stateOf(activityId: string): Promise<string> {
    const [row] = await ctx.ds.query(`SELECT state FROM activities WHERE id = $1`, [activityId]);
    return row.state;
  }

  async function bell(as: ReturnType<typeof http>, kind: string): Promise<any[]> {
    const res = await as.get('/notifications').expect(200);
    return (res.body.items as any[]).filter((n) => n.kind === kind);
  }

  it('zero suggestions: DONE and delivered automatically on behalf of the executor', async () => {
    const { me, admin, exec, activityId, fileId, premisesId } = await scenario(
      'UTU',
      'UTU_SEM_SUGESTOES.xlsm',
    );
    await me
      .post(`/activities/${activityId}/ai-review`)
      .send({ note: 'Segue sem a vistoria.' })
      .expect(201);

    expect(await processor.processNext()).toBe('done');

    const row = await reviewOf(activityId);
    expect(row).toMatchObject({
      status: 'DONE',
      attempts: 1,
      error_code: null,
      file_id: fileId,
      auto_delivered: true,
      model: 'claude-opus-5-5',
      input_tokens: 0,
      output_tokens: 0,
      locked_until: null,
      premises_file_ids: [premisesId],
    });
    expect(row.started_at).not.toBeNull();
    expect(row.finished_at).not.toBeNull();
    expect(row.scope_snapshot).toContain('Sigla: UTU001');
    expect(row.scope_partial).toBe(true);
    expect(await stateOf(activityId)).toBe('DELIVERED');

    const [event] = await ctx.ds.query(
      `SELECT data, reason, created_by FROM activity_events WHERE activity_id = $1 AND action = 'DELIVER'`,
      [activityId],
    );
    expect(event.data).toEqual({ source: 'AI_REVIEW', note: 'Segue sem a vistoria.' });
    expect(event.reason).toBe('Entregue automaticamente: pré-revisão da IA sem sugestões');
    expect(event.created_by).toBe(exec.id);

    const talk = await me.get(`/activities/${activityId}/comments`).expect(200);
    expect(talk.body.items).toEqual([
      expect.objectContaining({ kind: 'DELIVERY', text: 'Segue sem a vistoria.', mine: true }),
    ]);

    const done = await bell(me, 'AI_REVIEW_DONE');
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({
      title: 'Pré-revisão da IA concluída',
      link: `/parceiro/atividades/${activityId}`,
    });
    expect(done[0].body).toBe(
      'UTU001 · Pré-Solução (REV00): Nenhuma sugestão — documento entregue automaticamente.',
    );
    // The admins hear about the delivery as they would about a manual one.
    expect(await bell(admin, 'DELIVERED')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ link: `/admin/atividades/${activityId}` }),
      ]),
    );

    const audits = await ctx.ds.query(
      `SELECT action FROM audit_logs WHERE entity_id = $1 AND action LIKE 'ai_review.%' ORDER BY created_at`,
      [activityId],
    );
    expect(audits.map((a: any) => a.action)).toEqual(['ai_review.request', 'ai_review.done']);

    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body).toMatchObject({ status: 'DONE', autoDelivered: true, findings: [] });
  });

  it('with suggestions: DONE with the findings, the task stays in progress', async () => {
    const { me, activityId } = await scenario('NOR', 'solucao.xlsm');
    await me
      .post(`/activities/${activityId}/ai-review`)
      .send({ note: 'Falta a foto.' })
      .expect(201);

    expect(await processor.processNext()).toBe('done');

    const row = await reviewOf(activityId);
    expect(row).toMatchObject({ status: 'DONE', auto_delivered: false });
    expect(row.summary).toContain('Duas sugestões');
    const findings = await ctx.ds.query(
      `SELECT position, severity, section FROM ai_review_findings WHERE ai_review_id = $1 ORDER BY position`,
      [row.id],
    );
    expect(findings).toEqual([
      { position: 0, severity: 'IMPORTANT', section: 'Escopo da tarefa' },
      { position: 1, severity: 'RECOMMENDED', section: '2. Solução BBU' },
    ]);
    expect(await stateOf(activityId)).toBe('IN_PROGRESS');
    const done = await bell(me, 'AI_REVIEW_DONE');
    expect(done).toHaveLength(1);
    expect(done[0].body).toBe(
      'NOR001 · Pré-Solução (REV00): há 2 sugestões da IA. Confira e corrija antes de entregar.',
    );

    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body.findings).toHaveLength(2);
    // The note left with the request is waiting for that delivery, and is not published before it.
    const task = await me.get(`/activities/${activityId}`).expect(200);
    expect(task.body.aiReview.deliveryNote).toBe('Falta a foto.');
    const talk = await me.get(`/activities/${activityId}/comments`).expect(200);
    expect(talk.body.items).toEqual([]);
    // Now the executor delivers by hand.
    await me
      .post(`/activities/${activityId}/transitions`)
      .send({ action: 'DELIVER', expectedState: 'IN_PROGRESS' })
      .expect(200);
  });

  it('zero suggestions but another file uploaded after the request: DONE, not delivered', async () => {
    const { me, exec, activityId } = await scenario('NEW', 'NEW_SEM_SUGESTOES.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    await submit(exec.session, activityId, 'NEW_SEM_SUGESTOES_v2.xlsm');

    expect(await processor.processNext()).toBe('done');

    expect(await reviewOf(activityId)).toMatchObject({ status: 'DONE', auto_delivered: false });
    expect(await stateOf(activityId)).toBe('IN_PROGRESS');
    const done = await bell(me, 'AI_REVIEW_DONE');
    expect(done).toHaveLength(1);
    expect(done[0].body).toBe(
      'NEW001 · Pré-Solução (REV00): Nenhuma sugestão. Entregue quando puder.',
    );
  });

  it('zero suggestions but the admin changed the executor: not delivered', async () => {
    const { project, admin, me, activityId } = await scenario('SWP', 'SWP_SEM_SUGESTOES.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    const other = await createPartner(ctx);
    const otherExec = await userSession(ctx, UserRole.PARTNER, other.id);
    const assigned = await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [activityId], partnerId: other.id });
    expect(assigned.status).toBe(200);
    expect(assigned.body.updated).toBe(1);

    expect(await processor.processNext()).toBe('done');

    expect(await reviewOf(activityId)).toMatchObject({ status: 'DONE', auto_delivered: false });
    expect(await stateOf(activityId)).toBe('IN_PROGRESS');
    const [event] = await ctx.ds.query(
      `SELECT 1 FROM activity_events WHERE activity_id = $1 AND action = 'DELIVER'`,
      [activityId],
    );
    expect(event).toBeUndefined();
    // The current executor is told to deliver by hand.
    const done = await bell(http(ctx.app, otherExec.session), 'AI_REVIEW_DONE');
    expect(done).toHaveLength(1);
    expect(done[0].body).toBe(
      'SWP001 · Pré-Solução (REV00): Nenhuma sugestão. Entregue quando puder.',
    );
  });

  it('zero suggestions with the delivery not released yet: not delivered, the notice says so', async () => {
    const { me, activityId } = await scenario('REL', 'REL_SEM_SUGESTOES.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    // Parallel step still waiting for the previous one.
    await ctx.ds.query(`UPDATE activities SET delivery_released_at = NULL WHERE id = $1`, [
      activityId,
    ]);

    expect(await processor.processNext()).toBe('done');

    expect(await reviewOf(activityId)).toMatchObject({ status: 'DONE', auto_delivered: false });
    expect(await stateOf(activityId)).toBe('IN_PROGRESS');
    const done = await bell(me, 'AI_REVIEW_DONE');
    expect(done).toHaveLength(1);
    expect(done[0].body).toBe(
      'REL001 · Pré-Solução (REV00): Nenhuma sugestão. Entregue quando a entrega for liberada.',
    );
  });

  it('AI errors are retried (1 and 4 minutes later); the third failure fails the review', async () => {
    const { me, admin, activityId } = await scenario('RTY', 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    ai.failures = 3;
    const forceDue = () =>
      ctx.ds.query(
        `UPDATE ai_reviews SET next_attempt_at = now() - interval '1 second' WHERE activity_id = $1`,
        [activityId],
      );

    expect(await processor.processNext()).toBe('retry');
    let row = await reviewOf(activityId);
    expect(row).toMatchObject({
      status: 'QUEUED',
      attempts: 1,
      error_code: null,
      locked_until: null,
    });
    const wait1 = (new Date(row.next_attempt_at as Date).getTime() - Date.now()) / 60_000;
    expect(wait1).toBeGreaterThan(0.9);
    expect(wait1).toBeLessThan(1.1);
    // Not due yet: nothing to do.
    expect(await processor.processNext()).toBe('idle');

    await forceDue();
    expect(await processor.processNext()).toBe('retry');
    row = await reviewOf(activityId);
    expect(row).toMatchObject({ status: 'QUEUED', attempts: 2 });
    const wait2 = (new Date(row.next_attempt_at as Date).getTime() - Date.now()) / 60_000;
    expect(wait2).toBeGreaterThan(3.9);
    expect(wait2).toBeLessThan(4.1);

    await forceDue();
    expect(await processor.processNext()).toBe('failed');
    row = await reviewOf(activityId);
    expect(row).toMatchObject({
      status: 'FAILED',
      error_code: 'AI_ERROR',
      attempts: 3,
      next_attempt_at: null,
      locked_until: null,
      summary: null,
    });
    expect(row.finished_at).not.toBeNull();
    const findings = await ctx.ds.query(
      `SELECT id FROM ai_review_findings WHERE ai_review_id = $1`,
      [row.id],
    );
    expect(findings).toHaveLength(0);

    const failed = await bell(admin, 'AI_REVIEW_FAILED');
    expect(failed.filter((n) => n.link === `/admin/atividades/${activityId}`)).toHaveLength(1);
    expect(await bell(me, 'AI_REVIEW_FAILED')).toHaveLength(0);
    expect(await bell(me, 'AI_REVIEW_DONE')).toHaveLength(0);
  });

  it('an unreadable file fails at once (FILE_UNREADABLE): the executor and the admins are told', async () => {
    const { me, admin, activityId } = await scenario('BAD', 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    jest
      .spyOn(converter, 'toPdf')
      .mockRejectedValueOnce(new FileUnreadableError('Conversion exited with code 3'));

    expect(await processor.processNext()).toBe('failed');

    expect(await reviewOf(activityId)).toMatchObject({
      status: 'FAILED',
      error_code: 'FILE_UNREADABLE',
      attempts: 1,
      next_attempt_at: null,
    });
    const mine = await bell(me, 'AI_REVIEW_FAILED');
    expect(mine).toHaveLength(1);
    expect(mine[0].link).toBe(`/parceiro/atividades/${activityId}`);
    expect(mine[0].body).toContain('BAD001 · Pré-Solução (REV00)');
    const admins = await bell(admin, 'AI_REVIEW_FAILED');
    expect(admins.filter((n) => n.link === `/admin/atividades/${activityId}`)).toHaveLength(1);
    // The executor may upload another file and ask again.
    const view = await me.get(`/activities/${activityId}/ai-review`).expect(200);
    expect(view.body).toMatchObject({ status: 'FAILED', errorCode: 'FILE_UNREADABLE' });
  });

  it.each([
    ['a refusal', () => new AiReviewError('REFUSAL', 'declined')],
    ['an output cut at max_tokens', () => new AiReviewError('MAX_TOKENS', 'cut')],
    ['an API 400', () => Anthropic.APIError.generate(400, {}, 'bad request', new Headers())],
  ])('%s fails at once: retrying would not change it (AI_ERROR, 1 attempt)', async (_, error) => {
    const { me, admin, activityId } = await scenario(
      `DT${randomUUID().slice(0, 4).toUpperCase()}`,
      'solucao.xlsm',
    );
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    jest.spyOn(ai, 'review').mockRejectedValueOnce(error());

    expect(await processor.processNext()).toBe('failed');

    expect(await reviewOf(activityId)).toMatchObject({
      status: 'FAILED',
      error_code: 'AI_ERROR',
      attempts: 1,
      next_attempt_at: null,
      locked_until: null,
    });
    const admins = (await bell(admin, 'AI_REVIEW_FAILED')).filter(
      (n) => n.link === `/admin/atividades/${activityId}`,
    );
    expect(admins).toHaveLength(1);
    expect(admins[0].body).toContain('a IA recusou ou não concluiu a análise');
    // Not the executor's file: the executor is not told to upload another one.
    expect(await bell(me, 'AI_REVIEW_FAILED')).toHaveLength(0);
  });

  it('a database error recording a paid result fails at once (INTERNAL) instead of waiting for the timeout', async () => {
    const { me, admin, activityId } = await scenario('DBE', 'solucao.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    const audit = worker.get(AuditService);
    const record = audit.record.bind(audit);
    jest
      .spyOn(audit, 'record')
      .mockImplementation((action, ...rest) =>
        action === 'ai_review.done'
          ? Promise.reject(new QueryFailedError('INSERT INTO audit_logs', [], new Error('boom')))
          : record(action, ...rest),
      );
    const review = jest.spyOn(ai, 'review');

    expect(await processor.processNext()).toBe('failed');

    expect(review).toHaveBeenCalledTimes(1);
    const row = await reviewOf(activityId);
    expect(row).toMatchObject({
      status: 'FAILED',
      error_code: 'INTERNAL',
      attempts: 1,
      next_attempt_at: null,
      locked_until: null,
      summary: null,
      model: null,
    });
    // DONE and the findings were rolled back with the failed write: nothing of the result stays.
    const findings = await ctx.ds.query(
      `SELECT id FROM ai_review_findings WHERE ai_review_id = $1`,
      [row.id],
    );
    expect(findings).toHaveLength(0);
    const admins = (await bell(admin, 'AI_REVIEW_FAILED')).filter(
      (n) => n.link === `/admin/atividades/${activityId}`,
    );
    expect(admins).toHaveLength(1);
    expect(admins[0].body).toContain('o resultado da IA não pôde ser gravado');
    expect(await bell(me, 'AI_REVIEW_DONE')).toHaveLength(0);
    // Nothing left for the worker: no automatic retry of a paid call.
    expect(await processor.processNext()).toBe('idle');
  });

  it('a result that arrives after the admin waived the review is discarded', async () => {
    const { me, admin, activityId } = await scenario('WVR', 'WVR_SEM_SUGESTOES.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    jest.spyOn(converter, 'toPdf').mockImplementationOnce(async (xlsx, sheets) => {
      // The admin waives while the analysis is running.
      await admin
        .post(`/activities/${activityId}/ai-review/waive`)
        .send({ reason: 'Prazo do cliente.' })
        .expect(200);
      return new FakeConverter().toPdf(xlsx, sheets);
    });

    const review = jest.spyOn(ai, 'review');

    await processor.processNext();

    // Waived before the AI call: the call is not even made.
    expect(review).not.toHaveBeenCalled();
    const row = await reviewOf(activityId);
    expect(row).toMatchObject({ status: 'WAIVED', auto_delivered: false, summary: null });
    expect(await stateOf(activityId)).toBe('IN_PROGRESS');
    expect(await bell(me, 'AI_REVIEW_DONE')).toHaveLength(0);
  });

  it('a waiver during the AI call: the result is discarded, nothing is written nor delivered', async () => {
    const { me, admin, activityId } = await scenario('WVA', 'WVA_SEM_SUGESTOES.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    jest.spyOn(ai, 'review').mockImplementationOnce(async (input) => {
      await admin
        .post(`/activities/${activityId}/ai-review/waive`)
        .send({ reason: 'Prazo do cliente.' })
        .expect(200);
      return new FakeAiClient().review({
        ...input,
        document: { ...input.document, name: 'com sugestões.xlsm' },
      });
    });

    await processor.processNext();

    const row = await reviewOf(activityId);
    expect(row).toMatchObject({
      status: 'WAIVED',
      auto_delivered: false,
      summary: null,
      model: null,
    });
    const findings = await ctx.ds.query(
      `SELECT id FROM ai_review_findings WHERE ai_review_id = $1`,
      [row.id],
    );
    expect(findings).toHaveLength(0);
    expect(await stateOf(activityId)).toBe('IN_PROGRESS');
    expect(await bell(me, 'AI_REVIEW_DONE')).toHaveLength(0);
  });

  it('confidential project: the AI gets the full site identification and scope detail', async () => {
    const { project, me, activityId } = await scenario('SIG', 'solucao.xlsm', {
      confidential: true,
    });
    await ctx.ds.query(
      `UPDATE sites SET tower_owner = 'Torres Cliente Fictício',
              scope_detail = 'Intervenção: expansão 5G; Cliente: Cliente Fictício; Tecnologia a instalar: N3500'
        WHERE project_id = $1`,
      [project.id],
    );
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);

    expect(await processor.processNext()).toBe('done');

    const row = await reviewOf(activityId);
    expect(row.status).toBe('DONE');
    expect(row.scope_partial).toBe(false);
    expect(row.scope_snapshot).toContain('Detentora: Torres Cliente Fictício');
    expect(row.scope_snapshot).toContain('Cliente: Cliente Fictício');
    expect(row.scope_snapshot).toContain('Tecnologia a instalar: N3500');
    // The notices never name the confidential project.
    const [done] = await bell(me, 'AI_REVIEW_DONE');
    expect(done.body).toContain('SIG001 · Pré-Solução (REV00)');
    expect(done.body).not.toContain(project.name);
  });

  it('zero suggestions requested by the admin on behalf of the executor: not delivered', async () => {
    const { admin, me, activityId } = await scenario('ADM', 'ADM_SEM_SUGESTOES.xlsm');
    await admin.post(`/activities/${activityId}/ai-review`).send({}).expect(201);

    expect(await processor.processNext()).toBe('done');

    expect(await reviewOf(activityId)).toMatchObject({ status: 'DONE', auto_delivered: false });
    expect(await stateOf(activityId)).toBe('IN_PROGRESS');
    const done = await bell(me, 'AI_REVIEW_DONE');
    expect(done).toHaveLength(1);
    expect(done[0].body).toBe(
      'ADM001 · Pré-Solução (REV00): Nenhuma sugestão. Entregue quando puder.',
    );
  });

  it('zero suggestions and the delivery check itself fails: the executor is still told', async () => {
    const { me, activityId } = await scenario('CHK', 'CHK_SEM_SUGESTOES.xlsm');
    await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
    jest
      .spyOn(processor as any, 'autoDeliver')
      .mockRejectedValueOnce(new Error('connection terminated'));

    expect(await processor.processNext()).toBe('done');

    expect(await reviewOf(activityId)).toMatchObject({ status: 'DONE', auto_delivered: false });
    expect(await stateOf(activityId)).toBe('IN_PROGRESS');
    const done = await bell(me, 'AI_REVIEW_DONE');
    expect(done).toHaveLength(1);
    expect(done[0].body).toBe(
      'CHK001 · Pré-Solução (REV00): Nenhuma sugestão. Entregue quando puder.',
    );
  });

  describe('model, cost entries, topics and conversion by type', () => {
    const OPUS = { inputMicroUsd: 4_000_000, outputMicroUsd: 20_000_000 };
    const usage = {
      inputTokens: 1_000_000,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 100_000,
    };

    afterEach(async () => {
      await ctx.ds.query(`UPDATE app_settings SET ai_model = 'claude-opus-5-5' WHERE id = 1`);
      await ctx.ds.query(
        `UPDATE deliverable_types SET ai_report_sheets = '{Capa,SetUp,Energia,GABINETE*,"Tabela de Carregamento","DIAGRAMA DE RF E BBU*"}',
                ai_file_extensions = '{xlsm,xlsx}', ai_review_capable = true WHERE code = 'PRE-SOLUCAO'`,
      );
    });

    async function entriesOf(activityId: string): Promise<any[]> {
      return ctx.ds.query(
        `SELECT e.* FROM ai_usage_entries e JOIN ai_reviews r ON r.id = e.ai_review_id
          WHERE r.activity_id = $1 ORDER BY e.created_at`,
        [activityId],
      );
    }

    it('a finished analysis records one cost entry with the configured model', async () => {
      const { me, activityId } = await scenario('USG', 'USG_SEM_SUGESTOES.xlsm');
      await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
      jest.spyOn(ai, 'review').mockImplementationOnce(async (input) => ({
        ...(await new FakeAiClient().review(input)),
        usage,
      }));

      expect(await processor.processNext()).toBe('done');

      const rows = await entriesOf(activityId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        model: 'claude-opus-5-5',
        input_tokens: 1_000_000,
        output_tokens: 100_000,
        price_estimated: false,
      });
      expect(Number(rows[0].cost_micro_usd)).toBe(OPUS.inputMicroUsd + 2_000_000);
      expect((await reviewOf(activityId)).model).toBe('claude-opus-5-5');
    });

    it('the model of app_settings is read at each analysis and sent to the AI', async () => {
      const seen: string[] = [];
      const spy = jest.spyOn(ai, 'review').mockImplementation(async (input) => {
        seen.push(input.model);
        return new FakeAiClient().review(input);
      });
      const first = await scenario('MD1', 'MD1_SEM_SUGESTOES.xlsm');
      await first.me.post(`/activities/${first.activityId}/ai-review`).send({}).expect(201);
      await processor.processNext();
      await ctx.ds.query(`UPDATE app_settings SET ai_model = 'claude-sonnet-5-5' WHERE id = 1`);
      const second = await scenario('MD2', 'MD2_SEM_SUGESTOES.xlsm');
      await second.me.post(`/activities/${second.activityId}/ai-review`).send({}).expect(201);
      await processor.processNext();

      expect(seen).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5']);
      expect((await reviewOf(second.activityId)).model).toBe('claude-sonnet-5-5');
      const [entry] = await entriesOf(second.activityId);
      expect(entry.model).toBe('claude-sonnet-5-5');
      spy.mockRestore();
    });

    it('a model without a price is billed at the configured one and flagged as estimated', async () => {
      const { me, activityId } = await scenario('EST', 'EST_SEM_SUGESTOES.xlsm');
      await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
      jest.spyOn(ai, 'review').mockImplementationOnce(async (input) => ({
        ...(await new FakeAiClient().review(input)),
        model: 'claude-opus-5',
        usage,
      }));

      await processor.processNext();

      const [entry] = await entriesOf(activityId);
      expect(entry).toMatchObject({ model: 'claude-opus-5', price_estimated: true });
      expect(Number(entry.cost_micro_usd)).toBe(6_000_000);
      expect((await reviewOf(activityId)).model).toBe('claude-opus-5');
    });

    it('a fallback mid-answer bills each attempt at its own model', async () => {
      const { me, activityId } = await scenario('FBK', 'FBK_SEM_SUGESTOES.xlsm');
      await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
      const half = { ...usage, outputTokens: 0 };
      jest.spyOn(ai, 'review').mockImplementationOnce(async (input) => ({
        ...(await new FakeAiClient().review(input)),
        model: 'claude-sonnet-5-5',
        usage: { ...usage, inputTokens: 2_000_000 },
        parts: [
          { model: 'claude-opus-5-5', usage: half },
          { model: 'claude-sonnet-5-5', usage },
        ],
      }));

      await processor.processNext();

      const [entry] = await entriesOf(activityId);
      expect(entry).toMatchObject({ model: 'claude-sonnet-5-5', price_estimated: false });
      // Opus: 1 M input × 4,00. Sonnet: 1 M input × 2,00 + 0,1 M output × 10,00.
      expect(Number(entry.cost_micro_usd)).toBe(4_000_000 + 2_000_000 + 1_000_000);
    });

    it('a refusal that came with tokens is billed; a timeout without usage is not', async () => {
      const { me, activityId } = await scenario('REF', 'solucao.xlsm');
      await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
      jest
        .spyOn(ai, 'review')
        .mockRejectedValueOnce(new AiReviewError('REFUSAL', 'refused', usage, 'claude-opus-5-5'));
      expect(await processor.processNext()).toBe('failed');
      expect((await reviewOf(activityId)).status).toBe('FAILED');
      const rows = await entriesOf(activityId);
      expect(rows).toHaveLength(1);
      expect(Number(rows[0].cost_micro_usd)).toBe(6_000_000);

      const other = await scenario('TMO', 'solucao.xlsm');
      await other.me.post(`/activities/${other.activityId}/ai-review`).send({}).expect(201);
      jest.spyOn(ai, 'review').mockRejectedValueOnce(new AiReviewError('TIMEOUT', 'timed out'));
      expect(await processor.processNext()).toBe('retry');
      expect(await entriesOf(other.activityId)).toHaveLength(0);
    });

    it('a failing ledger insert does not fail the analysis', async () => {
      const { me, activityId } = await scenario('LGF', 'LGF_SEM_SUGESTOES.xlsm');
      await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
      const workerDs = worker.get(DataSource);
      const realQuery = workerDs.query.bind(workerDs);
      jest
        .spyOn(workerDs, 'query')
        .mockImplementation((q: string, params?: unknown[]) =>
          q.includes('INSERT INTO ai_usage_entries')
            ? Promise.reject(new Error('ledger down'))
            : realQuery(q, params),
        );

      expect(await processor.processNext()).toBe('done');
      jest.restoreAllMocks();
      expect((await reviewOf(activityId)).status).toBe('DONE');
      expect(await entriesOf(activityId)).toHaveLength(0);
    });

    it('findings keep their topic; the same topic in another case reuses it', async () => {
      const a = await scenario('TP1', 'solucao.xlsm');
      await a.me.post(`/activities/${a.activityId}/ai-review`).send({}).expect(201);
      await processor.processNext();
      const b = await scenario('TP2', 'solucao.xlsm');
      await b.me.post(`/activities/${b.activityId}/ai-review`).send({}).expect(201);
      jest.spyOn(ai, 'review').mockImplementationOnce(async (input): Promise<ReviewResult> => {
        const r = await new FakeAiClient().review(input);
        r.parsed.findings[0].topic = r.parsed.findings[0].topic.toUpperCase();
        return r;
      });
      await processor.processNext();

      const topicsOf = async (activityId: string) =>
        ctx.ds.query(
          `SELECT f.position, f.topic_id, t.name FROM ai_review_findings f
             JOIN ai_reviews r ON r.id = f.ai_review_id
             LEFT JOIN ai_finding_topics t ON t.id = f.topic_id
            WHERE r.activity_id = $1 ORDER BY f.position`,
          [activityId],
        );
      const first = await topicsOf(a.activityId);
      const second = await topicsOf(b.activityId);
      expect(first[0].topic_id).not.toBeNull();
      expect(first[1].topic_id).not.toBeNull();
      expect(first[0].topic_id).not.toBe(first[1].topic_id);
      expect(second[0].topic_id).toBe(first[0].topic_id);
      expect(second[0].name).toBe('Tecnologia da capa diverge da tarefa');
      const same = await ctx.ds.query(
        `SELECT id FROM ai_finding_topics WHERE normalized_name = $1`,
        [normalizeTopicName('Tecnologia da capa diverge da tarefa')],
      );
      expect(same).toHaveLength(1);
      expect(await topTopicNames(ctx.ds.manager)).toContain('Tecnologia da capa diverge da tarefa');
    });

    it('a spreadsheet type without configured sheets: the converter gets []', async () => {
      await ctx.ds.query(
        `UPDATE deliverable_types SET ai_report_sheets = '{}' WHERE code = 'PRE-SOLUCAO'`,
      );
      const { me, activityId } = await scenario('SHT', 'SHT_SEM_SUGESTOES.xlsm');
      await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
      const toPdf = jest.spyOn(converter, 'toPdf');

      await processor.processNext();

      expect(toPdf).toHaveBeenCalledTimes(1);
      expect(toPdf.mock.calls[0][1]).toEqual([]);
    });

    it.each([
      ['turned off', `ai_review_capable = false`],
      ['no longer accepting the file type', `ai_file_extensions = '{pdf}'`],
    ])('a queued analysis of a type %s fails before any download or AI call', async (_, set) => {
      const { me, activityId } = await scenario(
        `OFF${randomUUID().slice(0, 3).toUpperCase()}`,
        'OFF_SEM_SUGESTOES.xlsm',
      );
      await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
      await ctx.ds.query(`UPDATE deliverable_types SET ${set} WHERE code = 'PRE-SOLUCAO'`);
      const review = jest.spyOn(ai, 'review');
      const toPdf = jest.spyOn(converter, 'toPdf');

      expect(await processor.processNext()).toBe('failed');

      expect(await reviewOf(activityId)).toMatchObject({
        status: 'FAILED',
        error_code: 'FILE_UNREADABLE',
      });
      expect(review).not.toHaveBeenCalled();
      expect(toPdf).not.toHaveBeenCalled();
      expect(await entriesOf(activityId)).toHaveLength(0);
    });

    it('a pdf type with a pdf file: the converter is not called', async () => {
      await ctx.ds.query(
        `UPDATE deliverable_types SET ai_file_extensions = '{pdf}' WHERE code = 'PRE-SOLUCAO'`,
      );
      const { me, activityId } = await scenario('PDF', 'PDF_SEM_SUGESTOES.pdf');
      await me.post(`/activities/${activityId}/ai-review`).send({}).expect(201);
      const toPdf = jest.spyOn(converter, 'toPdf');
      const storage: StorageDriver = worker.get(STORAGE_DRIVER);
      const real = storage.getObject.bind(storage);
      jest
        .spyOn(storage, 'getObject')
        .mockImplementation(async (key: string) =>
          key.includes('.pdf') ? Buffer.from('%PDF-1.4 doc') : real(key),
        );

      expect(await processor.processNext()).toBe('done');
      expect(toPdf).not.toHaveBeenCalled();
    });
  });

  describe('material of the earlier steps', () => {
    /** The PPI of a scenario, started early, with its PDF uploaded and the review requested. */
    async function ppiReview(prefix: string) {
      const s = await scenario(prefix, 'x.xlsm');
      const put = async (session: Session, target: Record<string, string>, name: string) => {
        const up = await uploadSmall(ctx, session, target, name, Buffer.from(`%PDF-1.4 ${name}`));
        expect(up.status).toBe(200);
      };
      const cards = (await s.admin.get(`/activities?projectId=${s.project.id}`).expect(200)).body
        .items as any[];
      const ppi = cards.find((c) => c.deliverable.code === 'PPI');
      await ctx.ds.query(`UPDATE project_deliverables SET ai_review_enabled = true WHERE id = $1`, [
        ppi.projectDeliverableId,
      ]);
      const package_ = { purpose: 'INPUT_PACKAGE', siteId: ppi.site.id as string };
      await put(ctx.admin, { ...package_, activityId: s.activityId }, 'projeto-antigo.pdf');
      await put(ctx.admin, { ...package_, activityId: ppi.id }, 'do-ppi.pdf');
      await s.me
        .post(`/activities/${ppi.id}/transitions`)
        .send({ action: 'START', expectedState: ppi.state })
        .expect(200);
      await put(s.exec.session, { purpose: 'SUBMISSION', activityId: ppi.id }, 'ppi.pdf');
      await s.me.post(`/activities/${ppi.id}/ai-review`).send({}).expect(201);
      return { ...s, ppiId: ppi.id as string };
    }
    const sent = (review: jest.SpyInstance) =>
      (review.mock.calls[0][0].attachments as { name: string; step?: string }[]).map((a) => [
        a.step ?? null,
        a.name,
      ]);

    it('the PPI gets its own files first, then the Pré-Solução (spreadsheet as PDF) and its attachments', async () => {
      await ctx.ds.query(
        `UPDATE deliverable_types SET ai_review_capable = true, ai_file_extensions = '{xlsx,xlsm}',
                ai_report_sheets = '{Capa}' WHERE code = 'PRE-SOLUCAO'`,
      );
      const { ppiId } = await ppiReview('ANT');
      const review = jest.spyOn(ai, 'review');
      const toPdf = jest.spyOn(converter, 'toPdf');
      expect(await processor.processNext()).toBe('done');
      expect((await reviewOf(ppiId)).status).toBe('DONE');
      expect(sent(review)).toEqual([
        [null, 'do-ppi.pdf'],
        ['Pré-Solução', 'ANT001_PRE-SOLUCAO_REV00.xlsm.pdf'],
        ['Pré-Solução', 'projeto-antigo.pdf'],
      ]);
      // Its type's sheets, in the conversion time still left.
      expect(toPdf.mock.calls[0][1]).toEqual(['Capa']);
      expect((toPdf.mock.calls[0] as unknown[])[2]).toBeLessThanOrEqual(5 * 60 * 1000);
    });

    it('an earlier spreadsheet that cannot be converted is left out, and the review goes on', async () => {
      const { ppiId } = await ppiReview('ERR');
      const review = jest.spyOn(ai, 'review');
      jest.spyOn(converter, 'toPdf').mockRejectedValue(new FileUnreadableError());
      expect(await processor.processNext()).toBe('done');
      expect((await reviewOf(ppiId)).status).toBe('DONE');
      expect(sent(review)).toEqual([
        [null, 'do-ppi.pdf'],
        ['Pré-Solução', 'projeto-antigo.pdf'],
      ]);
    });
  });

  it('nothing in the queue: idle', async () => {
    expect(await processor.processNext()).toBe('idle');
  });
});
