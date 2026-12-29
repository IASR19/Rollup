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

/** Rollup Bot: who may chat about which project, privacy, queue rules, limit, timeout, unread. */
describe('Rollup Bot chat (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  /** A project (with or without premises) with one site assigned to the given executor. */
  async function projectFor(partnerId: string, prefix: string, premises = true) {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    if (premises)
      expect(
        (
          await uploadSmall(
            ctx,
            ctx.admin,
            { purpose: 'PREMISES', projectId: project.id },
            'premissas.pdf',
            Buffer.from('%PDF-1.4 premissas'),
          )
        ).status,
      ).toBe(200);
    await admin
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [{ line: 2, clientCode: `${prefix}-1`, siteCode: `${prefix}001`, uf: 'SP' }],
      })
      .expect(200);
    const [siteId] = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    await admin
      .post('/sites/bulk')
      .send({ projectId: project.id, siteIds: [siteId], action: 'ASSIGN_PARTNER', partnerId });
    return project;
  }

  async function scenario(prefix: string) {
    const partner = await createPartner(ctx);
    const exec = await userSession(ctx, UserRole.PARTNER, partner.id);
    const project = await projectFor(partner.id, prefix);
    const noPremises = await projectFor(partner.id, `${prefix}N`, false);
    return { partner, exec, me: http(ctx.app, exec.session), project, noPremises };
  }

  async function attach(
    session: Parameters<typeof uploadSmall>[1],
    projectId: string,
    name: string,
  ) {
    const res = await uploadSmall(
      ctx,
      session,
      { purpose: 'CHAT_ATTACHMENT', projectId },
      name,
      Buffer.from('conteúdo'),
    );
    expect(res.status).toBe(200);
    return res.body.id as string;
  }

  const sql = (q: string, params: unknown[] = []) => ctx.ds.query(q, params);

  it('lists only projects with premises the person works on; PMO has no chat', async () => {
    const { me, project, noPremises } = await scenario('CHA');
    const mine = await me.get('/chat/projects').expect(200);
    const ids = (mine.body.projects as { id: string }[]).map((p) => p.id);
    expect(ids).toContain(project.id);
    expect(ids).not.toContain(noPremises.id);
    expect(mine.body.selectedProjectId).toBeNull();

    const stranger = await userSession(ctx, UserRole.PARTNER, (await createPartner(ctx)).id);
    const theirs = await http(ctx.app, stranger.session).get('/chat/projects').expect(200);
    expect((theirs.body.projects as { id: string }[]).map((p) => p.id)).not.toContain(project.id);
    await http(ctx.app, stranger.session).get(`/chat/projects/${project.id}/messages`).expect(404);

    const admin = await http(ctx.app, ctx.admin).get('/chat/projects').expect(200);
    expect((admin.body.projects as { id: string }[]).map((p) => p.id)).toContain(project.id);

    const pmo = await userSession(ctx, UserRole.PMO);
    await http(ctx.app, pmo.session).get('/chat/projects').expect(403);
    await http(ctx.app, pmo.session).get('/chat/unread').expect(403);
  });

  it('remembers the chosen project and refuses one the person cannot chat about', async () => {
    const { me, project, noPremises } = await scenario('CHB');
    const saved = await me.put('/chat/project').send({ projectId: project.id }).expect(200);
    expect(saved.body.selectedProjectId).toBe(project.id);
    expect((await me.get('/chat/projects').expect(200)).body.selectedProjectId).toBe(project.id);
    await me.put('/chat/project').send({ projectId: noPremises.id }).expect(404);
  });

  it('queues a question with its files; nobody else reads the conversation or the files', async () => {
    const { me, exec, project, noPremises } = await scenario('CHC');
    const fileId = await attach(exec.session, project.id, 'print.png');
    // Wrong type and a project without premises are refused at the upload.
    const exe = await uploadSmall(
      ctx,
      exec.session,
      { purpose: 'CHAT_ATTACHMENT', projectId: project.id },
      'x.dwg',
      Buffer.from('x'),
    );
    expect(exe.status).toBe(400);
    const noProj = await uploadSmall(
      ctx,
      exec.session,
      { purpose: 'CHAT_ATTACHMENT', projectId: noPremises.id },
      'x.png',
      Buffer.from('x'),
    );
    expect(noProj.status).toBe(404);

    await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: '   ' })
      .expect(400)
      .expect((r) => expect(r.body.errorCode).toBe('CHAT_EMPTY_MESSAGE'));
    const sent = await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'Como preencho o disjuntor da BBU?', fileIds: [fileId] })
      .expect(201);
    expect(sent.body).toMatchObject({ role: 'USER', status: 'QUEUED' });
    expect(sent.body.attachments).toEqual([
      expect.objectContaining({ id: fileId, name: 'print.png', extension: 'png' }),
    ]);

    // One question at a time per conversation.
    await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'E a outra?' })
      .expect(409)
      .expect((r) => expect(r.body.errorCode).toBe('CHAT_PENDING'));
    // The same file cannot go with a second question.
    await sql(`UPDATE chat_messages SET status = 'FAILED' WHERE id = $1`, [sent.body.id]);
    await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'De novo', fileIds: [fileId] })
      .expect(400)
      .expect((r) => expect(r.body.errorCode).toBe('CHAT_ATTACHMENT_INVALID'));

    const conv = await me.get(`/chat/projects/${project.id}/messages`).expect(200);
    expect(conv.body.messages).toHaveLength(1);
    expect(conv.body.usedToday).toBe(1);

    // The admin sees only its own (empty) conversation and cannot reach the executor's file.
    const admin = http(ctx.app, ctx.admin);
    expect(
      (await admin.get(`/chat/projects/${project.id}/messages`).expect(200)).body.messages,
    ).toEqual([]);
    await admin.get(`/files/${fileId}/download`).expect(404);
    await admin.delete(`/files/${fileId}`).expect(404);
    await admin.post(`/chat/messages/${sent.body.id}/retry`).expect(404);
    // An admin's file cannot be sent by the executor either.
    const adminFile = await attach(ctx.admin, project.id, 'admin.pdf');
    await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'Pega o dele', fileIds: [adminFile] })
      .expect(400);
    await me.get(`/files/${fileId}/download`).expect(200);
  });

  it('retries a failed question without spending the daily limit, and stops at the limit', async () => {
    const { me, project } = await scenario('CHD');
    await http(ctx.app, ctx.admin)
      .patch('/ai-admin/settings')
      .send({ chatDailyLimit: 2 })
      .expect(200);
    try {
      const first = await me
        .post(`/chat/projects/${project.id}/messages`)
        .send({ text: 'Primeira' })
        .expect(201);
      await me.post(`/chat/messages/${first.body.id}/retry`).expect(400);
      await sql(
        `UPDATE chat_messages SET status = 'FAILED', error_code = 'AI_ERROR' WHERE id = $1`,
        [first.body.id],
      );
      const retried = await me.post(`/chat/messages/${first.body.id}/retry`).expect(200);
      expect(retried.body).toMatchObject({ status: 'QUEUED', errorCode: null });
      expect((await me.get(`/chat/projects/${project.id}/messages`)).body.usedToday).toBe(1);

      await sql(`UPDATE chat_messages SET status = 'DONE' WHERE id = $1`, [first.body.id]);
      await me.post(`/chat/projects/${project.id}/messages`).send({ text: 'Segunda' }).expect(201);
      await sql(
        `UPDATE chat_messages SET status = 'DONE' WHERE role = 'USER' AND status = 'QUEUED'
            AND conversation_id IN (SELECT id FROM chat_conversations WHERE project_id = $1)`,
        [project.id],
      );
      // An older failed question cannot go back to the queue (it would be answered out of place).
      await sql(
        `UPDATE chat_messages SET status = 'FAILED', error_code = 'AI_ERROR' WHERE id = $1`,
        [first.body.id],
      );
      await me
        .post(`/chat/messages/${first.body.id}/retry`)
        .expect(400)
        .expect((r) => expect(r.body.errorCode).toBe('TRANSITION_NOT_ALLOWED'));
      await me
        .post(`/chat/projects/${project.id}/messages`)
        .send({ text: 'Terceira' })
        .expect(400)
        .expect((r) => expect(r.body.errorCode).toBe('CHAT_DAILY_LIMIT'));
    } finally {
      await http(ctx.app, ctx.admin)
        .patch('/ai-admin/settings')
        .send({ chatDailyLimit: 30 })
        .expect(200);
    }
  });

  it('turned off, the chat is gone for executors and admins; superadmins keep it', async () => {
    const { me, exec, project } = await scenario('CHG');
    const other = await userSession(ctx, UserRole.ADMIN);
    const superadmin = http(ctx.app, ctx.admin);
    const people = [
      { who: me, session: exec.session },
      { who: http(ctx.app, other.session), session: other.session },
    ];
    const allow = (chatAudience: string) =>
      superadmin.patch('/ai-admin/settings').send({ chatAudience }).expect(200);
    const url = `/chat/projects/${project.id}`;

    expect((await superadmin.get('/ai-admin/settings').expect(200)).body.chatAudience).toBe(
      'EVERYONE',
    );
    const asked = await me.post(`${url}/messages`).send({ text: 'Antes' }).expect(201);
    await sql(`UPDATE chat_messages SET status = 'FAILED', error_code = 'AI_ERROR' WHERE id = $1`, [
      asked.body.id,
    ]);
    for (const field of ['chatAudience', 'chatDailyLimit', 'rankingMinDocs', 'prices', 'model'])
      await superadmin
        .patch('/ai-admin/settings')
        .send({ [field]: null })
        .expect(400);
    await superadmin.patch('/ai-admin/settings').send({ chatAudience: 'PMO' }).expect(400);
    // Only a superadmin changes it.
    await http(ctx.app, other.session)
      .patch('/ai-admin/settings')
      .send({ chatAudience: 'SUPERADMINS' })
      .expect(403);
    expect((await allow('SUPERADMINS')).body.chatAudience).toBe('SUPERADMINS');
    try {
      for (const { who, session } of people) {
        expect((await who.get('/chat/unread').expect(200)).body).toEqual({
          count: 0,
          enabled: false,
        });
        for (const res of [
          await who.get('/chat/projects'),
          await who.put('/chat/project').send({ projectId: project.id }),
          await who.get(`${url}/conversations`),
          await who.get(`${url}/messages`),
          await who.post(`${url}/messages`).send({ text: 'Oi' }),
          await who.post(`${url}/read`),
          await uploadSmall(
            ctx,
            session,
            { purpose: 'CHAT_ATTACHMENT', projectId: project.id },
            'print.png',
            Buffer.from('x'),
          ),
        ]) {
          expect(res.status).toBe(403);
          expect(res.body.errorCode).toBe('CHAT_DISABLED');
        }
      }
      const retry = await me.post(`/chat/messages/${asked.body.id}/retry`);
      expect(retry.body.errorCode).toBe('CHAT_DISABLED');

      expect((await superadmin.get('/chat/unread').expect(200)).body.enabled).toBe(true);
      await superadmin.get('/chat/projects').expect(200);
      await attach(ctx.admin, project.id, 'print.png');
      await superadmin.post(`${url}/messages`).send({ text: 'Só eu' }).expect(201);
    } finally {
      await allow('EVERYONE');
    }
    // Back on, with the conversation as it was.
    expect((await me.get('/chat/unread').expect(200)).body.enabled).toBe(true);
    const back = await me.get(`${url}/messages`).expect(200);
    expect((back.body.messages as { text: string }[]).map((m) => m.text)).toEqual(['Antes']);
    const [log] = await sql(
      `SELECT data FROM audit_logs WHERE action = 'ai_settings.update' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(log.data).toMatchObject({ fields: ['chatAudience'], chatAudience: 'EVERYONE' });
  });

  it('only for the admins: the executors lose the chat, the admins keep it', async () => {
    const { me, project } = await scenario('CHH');
    const admin = http(ctx.app, (await userSession(ctx, UserRole.ADMIN)).session);
    const superadmin = http(ctx.app, ctx.admin);
    const allow = (chatAudience: string) =>
      superadmin.patch('/ai-admin/settings').send({ chatAudience }).expect(200);
    const url = `/chat/projects/${project.id}/messages`;
    expect((await allow('ADMINS')).body.chatAudience).toBe('ADMINS');
    try {
      expect((await me.get('/chat/unread').expect(200)).body.enabled).toBe(false);
      const refused = await me.post(url).send({ text: 'Oi' }).expect(403);
      expect(refused.body.errorCode).toBe('CHAT_DISABLED');
      for (const who of [admin, superadmin]) {
        expect((await who.get('/chat/unread').expect(200)).body.enabled).toBe(true);
        await who.post(url).send({ text: 'Oi' }).expect(201);
      }
    } finally {
      await allow('EVERYONE');
    }
    await me.post(url).send({ text: 'Voltei' }).expect(201);
  });

  it('keeps separate conversations (sessions) per project, each with its own history', async () => {
    const { me, project } = await scenario('CHF');
    const conversations = async () =>
      (await me.get(`/chat/projects/${project.id}/conversations`).expect(200)).body.items as {
        id: string;
        title: string;
        pending: boolean;
        unread: boolean;
      }[];
    // The daily limit comes with the list, so a conversation not sent yet can show it.
    expect((await me.get(`/chat/projects/${project.id}/conversations`).expect(200)).body).toEqual({
      items: [],
      dailyLimit: expect.any(Number),
      usedToday: 0,
    });
    expect((await me.get(`/chat/projects/${project.id}/messages`).expect(200)).body).toMatchObject({
      conversationId: null,
      messages: [],
    });

    const first = await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'Qual disjuntor\n uso na UPEU?' })
      .expect(201);
    const a = first.body.conversationId as string;
    expect(a).toEqual(expect.any(String));

    // A new conversation does not wait for the other one's answer and starts without its history.
    const other = await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'O bloco de alarmes é padrão?', newConversation: true })
      .expect(201);
    const b = other.body.conversationId as string;
    expect(b).not.toBe(a);
    const inB = await me
      .get(`/chat/projects/${project.id}/messages?conversationId=${b}`)
      .expect(200);
    expect(inB.body).toMatchObject({ conversationId: b, pending: true });
    expect(inB.body.messages.map((m: { text: string }) => m.text)).toEqual([
      'O bloco de alarmes é padrão?',
    ]);
    // Without a conversation id: the most recent one.
    expect(
      (await me.get(`/chat/projects/${project.id}/messages`).expect(200)).body.conversationId,
    ).toBe(b);

    // Continuing the first one goes into it (and still waits for its own pending question).
    await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'E o de 32 A?', conversationId: a })
      .expect(409);
    await sql(`UPDATE chat_messages SET status = 'DONE' WHERE id = $1`, [first.body.id]);
    await sql(
      `INSERT INTO chat_messages (conversation_id, role, text, reply_to_id) VALUES ($1, 'BOT', 'Pelas premissas…', $2)`,
      [a, first.body.id],
    );
    const followUp = await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'E o de 32 A?', conversationId: a })
      .expect(201);
    expect(followUp.body.conversationId).toBe(a);

    const list = await conversations();
    expect(
      (await me.get(`/chat/projects/${project.id}/conversations`).expect(200)).body.usedToday,
    ).toBe(3);
    expect(list.map((c) => c.id)).toEqual([a, b]);
    expect(list[0]).toMatchObject({
      title: 'Qual disjuntor uso na UPEU?',
      pending: true,
      unread: true,
    });
    expect(list[1]).toMatchObject({ title: 'O bloco de alarmes é padrão?', unread: false });

    // Reading one conversation clears only its mark.
    await me.post(`/chat/projects/${project.id}/read?conversationId=${a}`).expect(204);
    expect((await conversations())[0].unread).toBe(false);

    // Nobody else reaches the conversation, not even through another project.
    const admin = http(ctx.app, ctx.admin);
    await admin.get(`/chat/projects/${project.id}/messages?conversationId=${a}`).expect(404);
    await admin
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'Entrando', conversationId: a })
      .expect(404);
    expect(
      (await admin.get(`/chat/projects/${project.id}/conversations`).expect(200)).body.items,
    ).toEqual([]);
  });

  it('fails a question waiting too long on read, marks new answers and counts them for the AI management', async () => {
    const { me, exec, project } = await scenario('CHE');
    const q = await me
      .post(`/chat/projects/${project.id}/messages`)
      .send({ text: 'Oi' })
      .expect(201);
    await sql(
      `UPDATE chat_messages SET requested_at = now() - interval '4 minutes' WHERE id = $1`,
      [q.body.id],
    );
    const conv = await me.get(`/chat/projects/${project.id}/messages`).expect(200);
    expect(conv.body.pending).toBe(false);
    expect(conv.body.messages[0]).toMatchObject({ status: 'FAILED', errorCode: 'TIMEOUT' });

    // The analysis service answers (simulated): a BOT row and its cost.
    await sql(`UPDATE chat_messages SET status = 'DONE', error_code = NULL WHERE id = $1`, [
      q.body.id,
    ]);
    await sql(
      `INSERT INTO chat_messages (conversation_id, role, text, reply_to_id)
       SELECT conversation_id, 'BOT', 'Olá! Pelas premissas…', id FROM chat_messages WHERE id = $1`,
      [q.body.id],
    );
    await sql(
      `INSERT INTO ai_usage_entries (chat_message_id, model, input_tokens, output_tokens, cost_micro_usd)
       VALUES ($1, 'claude-opus-5-5', 1000, 100, 250000)`,
      [q.body.id],
    );
    expect((await me.get('/chat/unread').expect(200)).body.count).toBe(1);
    await me.post(`/chat/projects/${project.id}/read`).expect(204);
    expect((await me.get('/chat/unread').expect(200)).body.count).toBe(0);

    const admin = http(ctx.app, ctx.admin);
    const chat = await admin.get('/ai-admin/chat').expect(200);
    expect(chat.body.byPerson).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: exec.id, questions: 1, microUsd: 250000 }),
      ]),
    );
    const overview = await admin.get('/ai-admin/overview').expect(200);
    expect(overview.body.monthChatMicroUsd).toBeGreaterThanOrEqual(250000);
    // Numbers only: the text of the conversation never reaches the AI management.
    expect(JSON.stringify(chat.body)).not.toContain('Oi');
  });
});
