import type { Response } from 'supertest';

import { UserRole } from '../src/common/types/cls-user';
import {
  allKeys,
  createPartner,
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

  it('a user changes their own password: other sessions end, this one goes on', async () => {
    const partner = await createPartner(ctx);
    const me = await userSession(ctx, UserRole.PARTNER, partner.id);
    const otherDevice = await login(ctx.app, me.email, TEST_PASSWORD);

    const wrong = await http(ctx.app, me.session)
      .post('/auth/password')
      .send({ currentPassword: 'nao-e-essa-1', newPassword: 'NovaSenha2027' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.errorCode).toBe('PASSWORD_INCORRECT');

    const weak = await http(ctx.app, me.session)
      .post('/auth/password')
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'curta' });
    expect(weak.status).toBe(400);

    const ok = await http(ctx.app, me.session)
      .post('/auth/password')
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'NovaSenha2027' })
      .expect(200);
    expect(ok.body.accessToken).toEqual(expect.any(String));
    expect(allKeys(ok.body).has('passwordHash')).toBe(false);

    // The renewed token works; the old one and the other device do not.
    await http(ctx.app, { ...me.session, token: ok.body.accessToken })
      .get('/auth/me')
      .expect(200);
    expect((await http(ctx.app, me.session).get('/auth/me')).status).toBe(401);
    expect((await http(ctx.app, otherDevice).get('/auth/me')).status).toBe(401);

    await expect(login(ctx.app, me.email, TEST_PASSWORD)).rejects.toThrow();
    await login(ctx.app, me.email, 'NovaSenha2027');
  });

  it('wrong current passwords lock the account like failed logins do', async () => {
    const partner = await createPartner(ctx);
    const me = await userSession(ctx, UserRole.PARTNER, partner.id);
    for (let i = 0; i < 5; i++) {
      const wrong = await http(ctx.app, me.session)
        .post('/auth/password')
        .send({ currentPassword: `errada-${i}-x9`, newPassword: 'NovaSenha2027' });
      expect(wrong.body.errorCode).toBe('PASSWORD_INCORRECT');
    }
    // Locked: even the right current password is refused, and so is the login.
    const locked = await http(ctx.app, me.session)
      .post('/auth/password')
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'NovaSenha2027' });
    expect(locked.status).toBe(403);
    expect(locked.body.errorCode).toBe('AUTH_ACCOUNT_LOCKED');
    await expect(login(ctx.app, me.email, TEST_PASSWORD)).rejects.toThrow();
  });

  it('the admin sets a password for anyone else, signing them out; never for themselves', async () => {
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

    const adminId = (await http(ctx.app, ctx.admin).get('/auth/me')).body.id as string;
    const self = await http(ctx.app, ctx.admin)
      .put(`/users/${adminId}/password`)
      .send({ password: 'OutraSenha2027' });
    expect(self.status).toBe(400);

    // Not for other roles.
    expect(
      (
        await http(ctx.app, pmoNow)
          .put(`/users/${adminId}/password`)
          .send({ password: 'OutraSenha2027' })
      ).status,
    ).toBe(403);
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
