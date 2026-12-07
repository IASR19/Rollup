import { randomUUID } from 'crypto';

import { UserRole } from '../src/common/types/cls-user';
import { LOCK_MINUTES, MAX_FAILED_LOGINS } from '../src/modules/auth/services/auth.service';
import {
  createPartner,
  http,
  setupApp,
  teardown,
  TEST_PASSWORD,
  TestContext,
  userSession,
} from './helpers';

const tokenOf = (url: string) => url.split('/acesso/')[1];

describe('Access links (invitation) and login lockout', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(() => teardown(ctx));

  async function invite(role = 'PMO', partnerId?: string) {
    const email = `inv-${randomUUID().slice(0, 8)}@e2e.test`;
    const res = await http(ctx.app, ctx.admin)
      .post('/users')
      .send({ name: 'Pessoa Convidada', email, role, ...(partnerId ? { partnerId } : {}) });
    expect(res.status).toBe(201);
    expect(res.body.user.status).toBe('PENDING');
    expect(res.body.accessLink.emailSent).toBe(false); // log driver in tests
    return { email, id: res.body.user.id as string, token: tokenOf(res.body.accessLink.url) };
  }

  it('invited user cannot log in until the link is used; the link works once', async () => {
    const partner = await createPartner(ctx);
    const { email, token } = await invite('PARTNER', partner.id);

    const before = await http(ctx.app).post('/auth/login').send({ email, password: TEST_PASSWORD });
    expect(before.status).toBe(401);

    const described = await http(ctx.app).get(`/auth/access/${token}`).expect(200);
    expect(described.body).toEqual({ name: 'Pessoa Convidada', email, purpose: 'INVITE' });

    const accepted = await http(ctx.app)
      .post('/auth/access/accept')
      .send({ token, password: TEST_PASSWORD });
    expect(accepted.status).toBe(200);
    expect(accepted.body.user.role).toBe('PARTNER');
    expect(accepted.body.user.partner.id).toBe(partner.id);

    const again = await http(ctx.app)
      .post('/auth/access/accept')
      .send({ token, password: 'Outra12345' });
    expect(again.status).toBe(400);
    expect(again.body.errorCode).toBe('AUTH_ACCESS_LINK_INVALID');

    await http(ctx.app).post('/auth/login').send({ email, password: TEST_PASSWORD }).expect(200);
  });

  it('a new link revokes the previous one', async () => {
    const { id, token: first } = await invite();
    const res = await http(ctx.app, ctx.admin).post(`/users/${id}/access-link`).expect(200);
    const second = tokenOf(res.body.url);
    expect((await http(ctx.app).get(`/auth/access/${first}`)).status).toBe(400);
    await http(ctx.app).get(`/auth/access/${second}`).expect(200);
  });

  it('a link of a deactivated company is not consumed and sets no password', async () => {
    const partner = await createPartner(ctx);
    const { email, token } = await invite('PARTNER', partner.id);
    await http(ctx.app, ctx.admin)
      .patch(`/partners/${partner.id}`)
      .send({ active: false })
      .expect(200);
    const res = await http(ctx.app)
      .post('/auth/access/accept')
      .send({ token, password: TEST_PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.errorCode).toBe('AUTH_USER_INACTIVE');
    // Reactivated company: the same link still works.
    await http(ctx.app, ctx.admin)
      .patch(`/partners/${partner.id}`)
      .send({ active: true })
      .expect(200);
    await http(ctx.app)
      .post('/auth/access/accept')
      .send({ token, password: TEST_PASSWORD })
      .expect(200);
    await http(ctx.app).post('/auth/login').send({ email, password: TEST_PASSWORD }).expect(200);
  });

  it('weak passwords are refused on the access page', async () => {
    const { token } = await invite();
    const res = await http(ctx.app).post('/auth/access/accept').send({ token, password: 'curta' });
    expect(res.status).toBe(400);
  });

  it(`locks the account after ${MAX_FAILED_LOGINS} wrong passwords; a new access link unlocks it`, async () => {
    const pmo = await userSession(ctx, UserRole.PMO);
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      const res = await http(ctx.app)
        .post('/auth/login')
        .send({ email: pmo.email, password: 'Errada12345' });
      expect(res.status).toBe(401);
      expect(res.body.errorCode).toBe('AUTH_INVALID_CREDENTIALS');
    }
    // Even the right password is refused while locked.
    const locked = await http(ctx.app)
      .post('/auth/login')
      .send({ email: pmo.email, password: TEST_PASSWORD });
    expect(locked.status).toBe(401);
    expect(locked.body.errorCode).toBe('AUTH_ACCOUNT_LOCKED');
    expect(locked.body.message).toContain(String(LOCK_MINUTES));

    const list = await http(ctx.app, ctx.admin).get('/users').expect(200);
    expect(list.body.items.find((u: { id: string }) => u.id === pmo.id).status).toBe('LOCKED');

    const link = await http(ctx.app, ctx.admin).post(`/users/${pmo.id}/access-link`).expect(200);
    await http(ctx.app)
      .post('/auth/access/accept')
      .send({ token: tokenOf(link.body.url), password: 'NovaSenha123' })
      .expect(200);
    await http(ctx.app)
      .post('/auth/login')
      .send({ email: pmo.email, password: 'NovaSenha123' })
      .expect(200);
  });

  it('wrong attempts on an unknown e-mail return the same generic error', async () => {
    const res = await http(ctx.app)
      .post('/auth/login')
      .send({ email: 'ninguem@e2e.test', password: 'Qualquer123' });
    expect(res.status).toBe(401);
    expect(res.body.errorCode).toBe('AUTH_INVALID_CREDENTIALS');
  });
});
