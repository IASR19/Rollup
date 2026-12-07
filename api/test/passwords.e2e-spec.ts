import type { Response } from 'supertest';

import { UserRole } from '../src/common/types/cls-user';
import { MailMessage, MailService } from '../src/modules/mail/mail.service';
import {
  allKeys,
  createPartner,
  createProject,
  http,
  login,
  Session,
  setupApp,
  teardown,
  TEST_PASSWORD,
  TestContext,
  userSession,
} from './helpers';

/** Session from a response that signs the person in (same cookies as the login). */
function sessionOf(res: Response): Session {
  const pairs = ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .map((c) => c.split(';')[0]);
  const csrf = pairs.find((p) => p.startsWith('rollup_csrf='))!.slice('rollup_csrf='.length);
  return { token: res.body.accessToken, csrf, cookie: pairs.join('; ') };
}

const tokenOf = (url: string) => url.split('/cadastro/')[1];

describe('Passwords: own change and admin reset (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  /** Captures the e-mails the app sends (as if Resend were on) and returns the last code. */
  function captureMail() {
    const mail = ctx.app.get(MailService);
    const sent: MailMessage[] = [];
    const enabled = jest.spyOn(mail, 'enabled', 'get').mockReturnValue(true);
    const send = jest.spyOn(mail, 'send').mockImplementation((m) => {
      sent.push(m);
      return Promise.resolve(true);
    });
    return {
      sent,
      code: () => /\b(\d{6})\b/.exec(sent[sent.length - 1]?.text ?? '')?.[1] ?? '',
      fail: () => send.mockResolvedValue(false),
      restore: () => {
        enabled.mockRestore();
        send.mockRestore();
      },
    };
  }

  it('own password change is confirmed by a code sent by e-mail', async () => {
    const mail = captureMail();
    try {
      const partner = await createPartner(ctx);
      const me = await userSession(ctx, UserRole.PARTNER, partner.id);
      const otherDevice = await login(ctx.app, me.email, TEST_PASSWORD);

      // Without the code the current-password route is refused (it is only for first access).
      const direct = await http(ctx.app, me.session)
        .post('/auth/password')
        .send({ currentPassword: TEST_PASSWORD, newPassword: 'NovaSenha2027' });
      expect(direct.status).toBe(400);
      expect(direct.body.errorCode).toBe('PASSWORD_CODE_REQUIRED');

      const asked = await http(ctx.app, me.session).post('/auth/password/code').expect(200);
      expect(asked.body.email).toBe(me.email);
      const codes = mail.sent.filter((m) => m.subject.startsWith('Código'));
      expect(codes).toHaveLength(1);
      expect(codes[0].to).toBe(me.email);
      const code = mail.code();
      expect(code).toMatch(/^\d{6}$/);
      // Only a hash is stored.
      const stored = await ctx.ds.query(
        `SELECT code_hash FROM password_change_codes WHERE user_id = $1`,
        [me.id],
      );
      expect(stored[0].code_hash).not.toContain(code);

      // A second request within a minute is refused.
      const again = await http(ctx.app, me.session).post('/auth/password/code');
      expect(again.status).toBe(429);
      expect(again.body.errorCode).toBe('PASSWORD_CODE_TOO_SOON');

      const wrongCode = code === '000000' ? '111111' : '000000';
      const wrong = await http(ctx.app, me.session)
        .post('/auth/password/confirm')
        .send({ code: wrongCode, newPassword: 'NovaSenha2027' });
      expect(wrong.status).toBe(400);
      expect(wrong.body.errorCode).toBe('PASSWORD_CODE_INVALID');

      const weak = await http(ctx.app, me.session)
        .post('/auth/password/confirm')
        .send({ code, newPassword: 'curta' });
      expect(weak.status).toBe(400);

      const ok = await http(ctx.app, me.session)
        .post('/auth/password/confirm')
        .send({ code, newPassword: 'NovaSenha2027' })
        .expect(200);
      expect(allKeys(ok.body).has('passwordHash')).toBe(false);

      // The renewed token works; the old one and the other device do not; the code is spent.
      const renewed = { ...me.session, token: ok.body.accessToken as string };
      await http(ctx.app, renewed).get('/auth/me').expect(200);
      expect((await http(ctx.app, me.session).get('/auth/me')).status).toBe(401);
      expect((await http(ctx.app, otherDevice).get('/auth/me')).status).toBe(401);
      const reuse = await http(ctx.app, renewed)
        .post('/auth/password/confirm')
        .send({ code, newPassword: 'OutraSenha2027' });
      expect(reuse.body.errorCode).toBe('PASSWORD_CODE_INVALID');

      await expect(login(ctx.app, me.email, TEST_PASSWORD)).rejects.toThrow();
      await login(ctx.app, me.email, 'NovaSenha2027');
    } finally {
      mail.restore();
    }
  });

  it('a code allows a few attempts, and a failed e-mail voids it', async () => {
    const mail = captureMail();
    try {
      const pmo = await userSession(ctx, UserRole.PMO);
      await http(ctx.app, pmo.session).post('/auth/password/code').expect(200);
      const code = mail.code();
      const wrongCode = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++)
        await http(ctx.app, pmo.session)
          .post('/auth/password/confirm')
          .send({ code: wrongCode, newPassword: 'NovaSenha2027' })
          .expect(400);
      // Five wrong attempts: even the right code no longer works.
      const late = await http(ctx.app, pmo.session)
        .post('/auth/password/confirm')
        .send({ code, newPassword: 'NovaSenha2027' });
      expect(late.body.errorCode).toBe('PASSWORD_CODE_INVALID');

      // E-mail failure: the request fails and the code it created is not usable.
      await ctx.ds.query(
        `UPDATE password_change_codes SET created_at = now() - interval '2 minutes' WHERE user_id = $1`,
        [pmo.id],
      );
      mail.fail();
      const down = await http(ctx.app, pmo.session).post('/auth/password/code');
      expect(down.status).toBe(503);
      expect(down.body.errorCode).toBe('MAIL_UNAVAILABLE');
      const usable = await ctx.ds.query(
        `SELECT COUNT(*)::int AS n FROM password_change_codes WHERE user_id = $1 AND used_at IS NULL`,
        [pmo.id],
      );
      expect(usable[0].n).toBe(0);
    } finally {
      mail.restore();
    }
  });

  it('wrong temporary passwords lock the account like failed logins do', async () => {
    const partner = await createPartner(ctx);
    const me = await userSession(ctx, UserRole.PARTNER, partner.id);
    await http(ctx.app, ctx.admin)
      .put(`/users/${me.id}/password`)
      .send({ password: 'Provisoria123' })
      .expect(200);
    const pending = await login(ctx.app, me.email, 'Provisoria123');
    for (let i = 0; i < 5; i++) {
      const wrong = await http(ctx.app, pending)
        .post('/auth/password')
        .send({ currentPassword: `errada-${i}-x9`, newPassword: 'NovaSenha2027' });
      expect(wrong.body.errorCode).toBe('PASSWORD_INCORRECT');
    }
    // Locked: even the right temporary password is refused, and so is the login.
    const locked = await http(ctx.app, pending)
      .post('/auth/password')
      .send({ currentPassword: 'Provisoria123', newPassword: 'NovaSenha2027' });
    expect(locked.status).toBe(403);
    expect(locked.body.errorCode).toBe('AUTH_ACCOUNT_LOCKED');
    await expect(login(ctx.app, me.email, 'Provisoria123')).rejects.toThrow();
  });

  it('the admin sets anyone’s password, their own included (not temporary then)', async () => {
    const pmo = await userSession(ctx, UserRole.PMO);
    const link = await http(ctx.app, ctx.admin).post(`/users/${pmo.id}/access-link`).expect(200);
    expect(link.body).toBeDefined();

    const res = await http(ctx.app, ctx.admin)
      .put(`/users/${pmo.id}/password`)
      .send({ password: 'DefinidaPeloAdmin9' })
      .expect(200);
    expect(allKeys(res.body).has('passwordHash')).toBe(false);
    expect((await http(ctx.app, pmo.session).get('/auth/me')).status).toBe(401);
    const pmoNow = await login(ctx.app, pmo.email, 'DefinidaPeloAdmin9');
    // Pending access links stop working.
    const open = await ctx.ds.query(
      `SELECT COUNT(*)::int AS n FROM user_tokens WHERE user_id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
      [pmo.id],
    );
    expect(open[0].n).toBe(0);

    const weak = await http(ctx.app, ctx.admin)
      .put(`/users/${pmo.id}/password`)
      .send({ password: 'semnumero' });
    expect(weak.status).toBe(400);

    // Their own password: allowed, ends their sessions, and is not a temporary one.
    const other = await userSession(ctx, UserRole.ADMIN);
    await http(ctx.app, other.session)
      .put(`/users/${other.id}/password`)
      .send({ password: 'MinhaNova2027' })
      .expect(200);
    expect((await http(ctx.app, other.session).get('/auth/me')).status).toBe(401);
    const relog = await http(ctx.app)
      .post('/auth/login')
      .send({ email: other.email, password: 'MinhaNova2027' })
      .expect(200);
    expect(relog.body.user.mustChangePassword).toBe(false);

    // Not for other roles.
    expect(
      (
        await http(ctx.app, pmoNow)
          .put(`/users/${other.id}/password`)
          .send({ password: 'OutraSenha2027' })
      ).status,
    ).toBe(403);
  });

  it('the admin deletes users (logically); executors leave the lists, history stays', async () => {
    const created = await http(ctx.app, ctx.admin)
      .post('/partners')
      .send({ name: 'Executor Apagado', email: 'apagado@e2e.test', document: '12345678000195' })
      .expect(201);
    const userId = created.body.executor.login.userId as string;
    const executorId = created.body.executor.id as string;
    const pmo = await userSession(ctx, UserRole.PMO);

    // One site of theirs: the first document already approved by the client, the next one open.
    const project = await createProject(ctx);
    await http(ctx.app, ctx.admin)
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [{ line: 2, clientCode: 'DEL-1', siteCode: 'DL001', uf: 'SP' }],
      })
      .expect(200);
    const siteId = (await http(ctx.app, ctx.admin).get(`/sites/ids?projectId=${project.id}`)).body
      .ids[0] as string;
    await http(ctx.app, ctx.admin)
      .post('/sites/bulk')
      .send({
        projectId: project.id,
        siteIds: [siteId],
        action: 'ASSIGN_PARTNER',
        partnerId: executorId,
      })
      .expect(200);
    const activityOf = async (step: number): Promise<string> =>
      (
        await ctx.ds.query(
          `SELECT id FROM activities WHERE site_id = $1 AND project_deliverable_id = $2`,
          [siteId, project.pipeline[step].id],
        )
      )[0].id;
    const done = await activityOf(0);
    const open = await activityOf(1);
    await ctx.ds.query(
      `UPDATE activities SET state = 'CLIENT_APPROVED', client_approved_at = now() WHERE id = $1`,
      [done],
    );

    // Not by other roles, never themselves.
    expect((await http(ctx.app, pmo.session).delete(`/users/${userId}`)).status).toBe(403);
    const adminId = (await http(ctx.app, ctx.admin).get('/auth/me')).body.id as string;
    expect((await http(ctx.app, ctx.admin).delete(`/users/${adminId}`)).status).toBe(400);

    await http(ctx.app, ctx.admin).delete(`/users/${userId}`).expect(204);
    await http(ctx.app, ctx.admin).delete(`/users/${userId}`).expect(404);
    await http(ctx.app, ctx.admin).get(`/users/${userId}`).expect(404);
    const users = await http(ctx.app, ctx.admin).get('/users').expect(200);
    expect(users.body.items.some((u: { id: string }) => u.id === userId)).toBe(false);
    const executors = await http(ctx.app, ctx.admin).get('/partners').expect(200);
    expect(
      executors.body.items.some((p: { id: string }) => p.id === created.body.executor.id),
    ).toBe(false);
    const lookups = await http(ctx.app, ctx.admin).get('/lookups').expect(200);
    expect(
      (lookups.body.partners ?? []).some((p: { id: string }) => p.id === created.body.executor.id),
    ).toBe(false);
    // Still in the database (history), but cannot sign in.
    const row = await ctx.ds.query(`SELECT deleted_at, active FROM users WHERE id = $1`, [userId]);
    expect(row[0].deleted_at).not.toBeNull();
    expect(row[0].active).toBe(false);
    await expect(
      login(ctx.app, 'apagado@e2e.test', created.body.temporaryPassword as string),
    ).rejects.toThrow();

    // Delivered work keeps their name; work not delivered yet waits for another executor.
    const owners = await ctx.ds.query(`SELECT id, partner_id FROM activities WHERE id = ANY($1)`, [
      [done, open],
    ]);
    const ownerOf = (id: string) => owners.find((o: { id: string }) => o.id === id).partner_id;
    expect(ownerOf(done)).toBe(executorId);
    expect(ownerOf(open)).toBeNull();
    const event = await ctx.ds.query(
      `SELECT data FROM activity_events WHERE activity_id = $1 AND kind = 'ASSIGN' ORDER BY created_at DESC LIMIT 1`,
      [open],
    );
    expect(event[0].data).toEqual({ from: executorId, to: null });

    // E-mail and CNPJ are free for a new executor.
    await http(ctx.app, ctx.admin)
      .post('/partners')
      .send({ name: 'Executor Novo', email: 'apagado@e2e.test', document: '12345678000195' })
      .expect(201);

    // A PMO can be deleted too; their session ends.
    await http(ctx.app, ctx.admin).delete(`/users/${pmo.id}`).expect(204);
    expect((await http(ctx.app, pmo.session).get('/auth/me')).status).toBe(401);
  });

  it('a manual executor gets a temporary password and must change it before anything else', async () => {
    const created = await http(ctx.app, ctx.admin)
      .post('/partners')
      .send({ name: 'Executor Provisorio', email: 'provisorio@e2e.test' })
      .expect(201);
    const temporary = created.body.temporaryPassword as string;
    expect(created.body.executor.login.status).toBe('TEMPORARY');

    const first = await http(ctx.app).post('/auth/login').send({
      email: 'provisorio@e2e.test',
      password: temporary,
    });
    expect(first.status).toBe(200);
    expect(first.body.user.mustChangePassword).toBe(true);
    const pending = sessionOf(first);

    // Only the session routes work until the password is changed (checked on the server).
    const blocked = await http(ctx.app, pending).get('/partners/me');
    expect(blocked.status).toBe(403);
    expect(blocked.body.errorCode).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await http(ctx.app, pending).get('/auth/me')).body.mustChangePassword).toBe(true);

    const changed = await http(ctx.app, pending)
      .post('/auth/password')
      .send({ currentPassword: temporary, newPassword: 'MinhaPropria2027' })
      .expect(200);
    expect(changed.body.user.mustChangePassword).toBe(false);
    const fresh = { ...pending, token: changed.body.accessToken as string };
    await http(ctx.app, fresh).get('/partners/me').expect(200);

    const list = await http(ctx.app, ctx.admin).get('/partners').expect(200);
    const row = list.body.items.find((i: { id: string }) => i.id === created.body.executor.id);
    expect(row.login.status).toBe('ACTIVE');
  });

  it('a password set by the admin must also be changed at the next login', async () => {
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    await http(ctx.app, ctx.admin)
      .put(`/users/${p.id}/password`)
      .send({ password: 'Provisoria123' })
      .expect(200);
    const res = await http(ctx.app)
      .post('/auth/login')
      .send({ email: p.email, password: 'Provisoria123' })
      .expect(200);
    expect(res.body.user.mustChangePassword).toBe(true);
    expect((await http(ctx.app, sessionOf(res)).get('/activities')).status).toBe(403);
  });

  it('a shared sign-up link lets several people create their own executor account', async () => {
    const company = await http(ctx.app, ctx.admin)
      .post('/companies')
      .send({ name: 'Empresa do Link' })
      .expect(201);
    const link = await http(ctx.app, ctx.admin)
      .post('/signup-links')
      .send({ label: 'Turma de dezembro', companyId: company.body.id, days: 3, maxUses: 2 })
      .expect(201);
    expect(link.body).toMatchObject({ status: 'ACTIVE', uses: 0, maxUses: 2 });
    const token = tokenOf(link.body.url);

    const info = await http(ctx.app).get(`/auth/signup/${token}`).expect(200);
    expect(info.body).toEqual({ companyName: 'Empresa do Link', expiresAt: expect.any(String) });

    const weak = await http(ctx.app)
      .post('/auth/signup')
      .send({ token, name: 'Pessoa Um', email: 'um@e2e.test', password: 'curta' });
    expect(weak.status).toBe(400);

    const one = await http(ctx.app)
      .post('/auth/signup')
      .send({ token, name: 'Pessoa Um', email: 'um@e2e.test', password: 'SenhaUm2027' })
      .expect(200);
    expect(one.body.user).toMatchObject({ role: 'PARTNER', mustChangePassword: false });
    expect(allKeys(one.body).has('passwordHash')).toBe(false);
    const me = await http(ctx.app, sessionOf(one)).get('/partners/me').expect(200);
    expect(me.body.companyName).toBe('Empresa do Link');

    // Same e-mail again: conflict, and the use is not counted.
    const dup = await http(ctx.app)
      .post('/auth/signup')
      .send({ token, name: 'Outra', email: 'um@e2e.test', password: 'SenhaDois2027' });
    expect(dup.status).toBe(409);

    await http(ctx.app)
      .post('/auth/signup')
      .send({ token, name: 'Pessoa Dois', email: 'dois@e2e.test', password: 'SenhaDois2027' })
      .expect(200);
    // The limit is reached.
    const full = await http(ctx.app)
      .post('/auth/signup')
      .send({ token, name: 'Pessoa Tres', email: 'tres@e2e.test', password: 'SenhaTres2027' });
    expect(full.status).toBe(400);
    expect(full.body.errorCode).toBe('SIGNUP_LINK_INVALID');
    expect((await http(ctx.app).get(`/auth/signup/${token}`)).status).toBe(400);

    const listed = await http(ctx.app, ctx.admin).get('/signup-links').expect(200);
    expect(listed.body.items.find((l: { id: string }) => l.id === link.body.id)).toMatchObject({
      status: 'FULL',
      uses: 2,
    });
    const notified = await ctx.ds.query(
      `SELECT COUNT(*)::int AS n FROM notifications WHERE kind = 'SIGNUP'`,
    );
    expect(notified[0].n).toBeGreaterThanOrEqual(2);

    // Revoked links stop working at once.
    const open = await http(ctx.app, ctx.admin).post('/signup-links').send({}).expect(201);
    await http(ctx.app, ctx.admin).post(`/signup-links/${open.body.id}/revoke`).expect(200);
    const revoked = await http(ctx.app)
      .post('/auth/signup')
      .send({
        token: tokenOf(open.body.url),
        name: 'Pessoa Quatro',
        email: 'quatro@e2e.test',
        password: 'SenhaQuatro2027',
      });
    expect(revoked.status).toBe(400);
    expect((await http(ctx.app).get('/auth/signup/nao-existe-esse-token')).status).toBe(400);

    // Admin only.
    expect((await http(ctx.app, sessionOf(one)).get('/signup-links')).status).toBe(403);
    const pmo = await userSession(ctx, UserRole.PMO);
    expect((await http(ctx.app, pmo.session).post('/signup-links').send({})).status).toBe(403);
  });
});
