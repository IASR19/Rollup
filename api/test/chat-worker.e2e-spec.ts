// Fakes only: the analysis service never calls the real AI nor LibreOffice in the tests.
process.env.AI_REVIEW_DRIVER = 'fake';
process.env.REPORT_CONVERTER = 'fake';

import { Test, TestingModule } from '@nestjs/testing';

import { UserRole } from '../src/common/types/cls-user';
import { FakeAiClient } from '../src/worker/ai-client';
import { AI_CLIENT } from '../src/worker/ai-review.processor';
import { ChatProcessor } from '../src/worker/chat.processor';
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

/** A PNG header the worker accepts (signature + IHDR with 100 × 80). */
function png(): Buffer {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(100, 16);
  b.writeUInt32BE(80, 20);
  return b;
}

/** Rollup Bot's queue in the analysis service: answer, failures, files and the premises cache. */
describe('Rollup Bot worker (e2e)', () => {
  let ctx: TestContext;
  let worker: TestingModule;
  let processor: ChatProcessor;
  let ai: FakeAiClient;

  beforeAll(async () => {
    ctx = await setupApp();
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    worker.useLogger(false);
    await worker.init();
    processor = worker.get(ChatProcessor);
    ai = worker.get(AI_CLIENT);
  });

  afterAll(async () => {
    await worker?.close();
    await teardown(ctx);
  });

  // Questions left by other suites would be answered first.
  beforeEach(() =>
    ctx.ds.query(
      `UPDATE chat_messages SET status = 'FAILED', error_code = 'TIMEOUT'
        WHERE role = 'USER' AND status IN ('QUEUED', 'PROCESSING')`,
    ),
  );

  const sql = (q: string, params: unknown[] = []) => ctx.ds.query(q, params);

  async function scenario(prefix: string) {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    const premises = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'PREMISES', projectId: project.id },
      'Premissas NE.pdf',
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
    return {
      project,
      exec,
      me: http(ctx.app, exec.session),
      premisesId: premises.body.id as string,
    };
  }

  async function attach(session: Session, projectId: string, name: string, data: Buffer) {
    const res = await uploadSmall(
      ctx,
      session,
      { purpose: 'CHAT_ATTACHMENT', projectId },
      name,
      data,
    );
    expect(res.status).toBe(200);
    return res.body.id as string;
  }

  async function ask(
    me: ReturnType<typeof http>,
    projectId: string,
    text: string,
    fileIds: string[] = [],
  ) {
    const res = await me
      .post(`/chat/projects/${projectId}/messages`)
      .send({ text, fileIds })
      .expect(201);
    return res.body.id as string;
  }

  it('answers a question: BOT message, DONE, usage; the attachments are deleted at the provider', async () => {
    const s = await scenario('CW1');
    const photo = await attach(s.exec.session, s.project.id, 'bloco.png', png());
    const id = await ask(s.me, s.project.id, 'Como preencho o disjuntor?', [photo]);
    const before = ai.uploaded.length;

    expect(await processor.processNext()).toBe('done');

    const [q] = await sql(
      `SELECT status, error_code, model, premises_file_ids FROM chat_messages WHERE id = $1`,
      [id],
    );
    expect(q).toMatchObject({ status: 'DONE', error_code: null });
    expect(q.premises_file_ids).toEqual([s.premisesId]);
    const bot = await sql(`SELECT role, text FROM chat_messages WHERE reply_to_id = $1`, [id]);
    expect(bot).toHaveLength(1);
    expect(bot[0].text).toContain('Premissas NE.pdf');
    const usage = await sql(
      `SELECT ai_review_id, input_tokens FROM ai_usage_entries WHERE chat_message_id = $1`,
      [id],
    );
    expect(usage).toEqual([{ ai_review_id: null, input_tokens: 1200 }]);

    const request = ai.chats[ai.chats.length - 1];
    expect(request.premises.map((p) => p.name)).toEqual(['Premissas NE.pdf']);
    expect(request.attachments).toEqual([
      expect.objectContaining({ name: 'bloco.png', kind: 'image' }),
    ]);
    expect(request.turns[request.turns.length - 1]).toMatchObject({ role: 'user' });
    // Premise + photo uploaded; only the photo deleted (the premise stays cached).
    const fresh = ai.uploaded.slice(before);
    expect(fresh).toHaveLength(2);
    const photoRemote = request.attachments[0].fileId;
    expect(ai.deleted).toContain(photoRemote);
    expect(ai.deleted).not.toContain(request.premises[0].fileId);
    const [remote] = await sql(`SELECT remote_id FROM ai_remote_files WHERE file_id = $1`, [
      s.premisesId,
    ]);
    expect(remote.remote_id).toBe(request.premises[0].fileId);

    const conversation = await s.me.get(`/chat/projects/${s.project.id}/messages`).expect(200);
    expect(conversation.body.pending).toBe(false);
    expect((conversation.body.messages as { role: string }[]).map((m) => m.role)).toEqual([
      'USER',
      'BOT',
    ]);
  });

  it('a follow-up reuses the cached premise, sends the history and the previous photo again', async () => {
    const s = await scenario('CW2');
    const photo = await attach(s.exec.session, s.project.id, 'bloco.png', png());
    await ask(s.me, s.project.id, 'O que vai neste bloco?', [photo]);
    expect(await processor.processNext()).toBe('done');
    const first = ai.chats[ai.chats.length - 1];

    const sheet = await attach(
      s.exec.session,
      s.project.id,
      'pre-solucao.xlsm',
      Buffer.from('xlsm'),
    );
    await ask(s.me, s.project.id, 'E o bloco de baixo? Mandei a planilha.', [sheet]);
    const before = ai.uploaded.length;
    expect(await processor.processNext()).toBe('done');
    const second = ai.chats[ai.chats.length - 1];

    expect(second.premises[0].fileId).toBe(first.premises[0].fileId);
    // Only the two files of the question went up again: the spreadsheet (as PDF) and the photo.
    expect(ai.uploaded.length - before).toBe(2);
    expect(second.attachments).toEqual([
      expect.objectContaining({ name: 'pre-solucao.xlsm', kind: 'pdf' }),
    ]);
    expect(second.previousAttachments).toEqual([
      expect.objectContaining({ name: 'bloco.png', kind: 'image' }),
    ]);
    expect(second.turns.map((t) => t.role)).toEqual(['user', 'assistant', 'user']);
    expect(second.turns[0].text).toContain('[anexo: bloco.png]');
  });

  it('a failed call: FAILED (AI_ERROR) without an answer, the usage still recorded; the retry answers', async () => {
    const s = await scenario('CW3');
    const id = await ask(s.me, s.project.id, 'FALHAR_CHAT por favor');

    expect(await processor.processNext()).toBe('failed');
    const [q] = await sql(`SELECT status, error_code FROM chat_messages WHERE id = $1`, [id]);
    expect(q).toEqual({ status: 'FAILED', error_code: 'AI_ERROR' });
    expect(await sql(`SELECT 1 FROM chat_messages WHERE reply_to_id = $1`, [id])).toHaveLength(0);
    expect(
      await sql(`SELECT 1 FROM ai_usage_entries WHERE chat_message_id = $1`, [id]),
    ).toHaveLength(1);

    await s.me.post(`/chat/messages/${id}/retry`).expect(200);
    await sql(`UPDATE chat_messages SET text = 'agora vai' WHERE id = $1`, [id]);
    expect(await processor.processNext()).toBe('done');
    const [again] = await sql(`SELECT status, attempts FROM chat_messages WHERE id = $1`, [id]);
    expect(again).toEqual({ status: 'DONE', attempts: 2 });
  });

  it('an attachment the model cannot read fails the question (FILE_UNREADABLE) before any call', async () => {
    const s = await scenario('CW4');
    const fake = await attach(s.exec.session, s.project.id, 'foto.png', Buffer.from('não é png'));
    const id = await ask(s.me, s.project.id, 'E isto?', [fake]);
    const calls = ai.chats.length;

    expect(await processor.processNext()).toBe('failed');
    const [q] = await sql(`SELECT status, error_code FROM chat_messages WHERE id = $1`, [id]);
    expect(q).toEqual({ status: 'FAILED', error_code: 'FILE_UNREADABLE' });
    expect(ai.chats.length).toBe(calls);
  });

  it('a question whose premises were removed meanwhile fails with NO_PREMISES', async () => {
    const s = await scenario('CW5');
    const id = await ask(s.me, s.project.id, 'Pergunta');
    await sql(`UPDATE files SET deleted_at = now() WHERE id = $1`, [s.premisesId]);

    expect(await processor.processNext()).toBe('failed');
    const [q] = await sql(`SELECT error_code FROM chat_messages WHERE id = $1`, [id]);
    expect(q.error_code).toBe('NO_PREMISES');
  });

  it('a question waiting too long is failed (TIMEOUT) instead of answered; nothing else: idle', async () => {
    const s = await scenario('CW6');
    const id = await ask(s.me, s.project.id, 'Pergunta antiga');
    await sql(
      `UPDATE chat_messages SET requested_at = now() - interval '4 minutes' WHERE id = $1`,
      [id],
    );

    expect(await processor.processNext()).toBe('idle');
    const [q] = await sql(`SELECT status, error_code FROM chat_messages WHERE id = $1`, [id]);
    expect(q).toEqual({ status: 'FAILED', error_code: 'TIMEOUT' });
  });
});
