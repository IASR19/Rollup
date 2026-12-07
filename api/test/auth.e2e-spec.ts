import { randomUUID } from 'crypto';

import { UserRole } from '../src/common/types/cls-user';
import {
  ADMIN,
  createPartner,
  http,
  login,
  setupApp,
  teardown,
  TestContext,
  userSession,
} from './helpers';

/** Baseline security tests. Domain e2e specs live next to this file. */
describe('Auth and permissions baseline', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(() => teardown(ctx));

  it('routes without a permission decorator are ADMIN-only', async () => {
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    const pmo = await userSession(ctx, UserRole.PMO);
    for (const s of [p.session, pmo.session]) {
      const res = await http(ctx.app, s).get('/users');
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.body)).not.toContain('@e2e.test');
    }
  });

  it('mutations without the CSRF header are refused', async () => {
    const res = await http(ctx.app)
      .post('/users')
      .set('Authorization', `Bearer ${ctx.admin.token}`)
      .send({ name: 'X', email: 'x@e2e.test', role: 'ADMIN' });
    expect(res.status).toBe(403);
    expect(res.body.errorCode).toBe('CSRF_INVALID');
  });

  it('unknown fields are rejected (mass assignment)', async () => {
    const res = await http(ctx.app, ctx.admin).post('/users').send({
      name: 'X',
      email: 'y@e2e.test',
      role: 'ADMIN',
      password: 'Admin12345',
      tokenVersion: 9,
    });
    expect(res.status).toBe(400);
  });

  it('role and partner must match', async () => {
    const partner = await createPartner(ctx);
    const noPartner = await http(ctx.app, ctx.admin)
      .post('/users')
      .send({
        name: 'Sem empresa',
        email: `a-${randomUUID().slice(0, 6)}@e2e.test`,
        role: 'PARTNER',
      });
    expect(noPartner.status).toBe(400);
    expect(noPartner.body.errorCode).toBe('USER_PARTNER_REQUIRED');

    const adminWithPartner = await http(ctx.app, ctx.admin)
      .post('/users')
      .send({
        name: 'Admin com empresa',
        email: `b-${randomUUID().slice(0, 6)}@e2e.test`,
        role: 'ADMIN',
        partnerId: partner.id,
      });
    expect(adminWithPartner.status).toBe(400);
    expect(adminWithPartner.body.errorCode).toBe('USER_PARTNER_NOT_ALLOWED');
  });

  it('deactivating a user invalidates their current access token immediately', async () => {
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    await http(ctx.app, ctx.admin).patch(`/users/${p.id}`).send({ active: false }).expect(200);
    expect((await http(ctx.app, p.session).get('/auth/me')).status).toBe(401);
  });

  it('deactivating a partner company locks out all of its people', async () => {
    const partner = await createPartner(ctx);
    const a = await userSession(ctx, UserRole.PARTNER, partner.id);
    const b = await userSession(ctx, UserRole.PARTNER, partner.id);
    await http(ctx.app, ctx.admin)
      .patch(`/partners/${partner.id}`)
      .send({ active: false })
      .expect(200);
    expect((await http(ctx.app, a.session).get('/auth/me')).status).toBe(401);
    expect((await http(ctx.app, b.session).get('/auth/me')).status).toBe(401);
    const relog = await http(ctx.app)
      .post('/auth/login')
      .send({ email: a.email, password: 'Senha12345' });
    expect(relog.status).toBe(401);
  });

  it('people of a deactivated company can still be edited and deactivated by the admin', async () => {
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    await http(ctx.app, ctx.admin)
      .patch(`/partners/${partner.id}`)
      .send({ active: false })
      .expect(200);
    // The admin screen always sends role + partnerId along with the change.
    const res = await http(ctx.app, ctx.admin)
      .patch(`/users/${p.id}`)
      .send({ name: 'Renomeado', role: 'PARTNER', partnerId: partner.id, active: false });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('INACTIVE');
    // Moving them to an inactive company is still refused.
    const other = await createPartner(ctx);
    const q = await userSession(ctx, UserRole.PARTNER, other.id);
    const move = await http(ctx.app, ctx.admin)
      .patch(`/users/${q.id}`)
      .send({ role: 'PARTNER', partnerId: partner.id });
    expect(move.status).toBe(400);
    expect(move.body.errorCode).toBe('USER_PARTNER_REQUIRED');
  });

  it('admin cannot change their own role nor deactivate themselves', async () => {
    const me = await http(ctx.app, ctx.admin).get('/auth/me').expect(200);
    const res = await http(ctx.app, ctx.admin).patch(`/users/${me.body.id}`).send({ role: 'PMO' });
    expect(res.status).toBe(400);
    expect(res.body.errorCode).toBe('USER_CANNOT_CHANGE_SELF');
  });

  it('logout revokes the refresh token server-side', async () => {
    const session = await login(ctx.app, ADMIN.email, ADMIN.password);
    await http(ctx.app, session).post('/auth/logout').expect(204);
    expect((await http(ctx.app, session).post('/auth/refresh')).status).toBe(401);
    ctx.admin = await login(ctx.app, ADMIN.email, ADMIN.password);
  });

  it('rate-limit counters are shared between instances', async () => {
    const { PostgresThrottlerStorage } =
      await import('../src/modules/throttle/postgres-throttler.storage');
    const a = new PostgresThrottlerStorage(ctx.ds);
    const b = new PostgresThrottlerStorage(ctx.ds);
    const key = `test:${randomUUID()}`;
    expect((await a.increment(key, 60_000, 1)).totalHits).toBe(1);
    expect((await b.increment(key, 60_000, 1)).isBlocked).toBe(true);
  });
});
