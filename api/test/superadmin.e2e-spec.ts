import { randomUUID } from 'crypto';
import { Not, QueryFailedError } from 'typeorm';

import { ClsUser, UserRole } from '../src/common/types/cls-user';
import { User } from '../src/modules/users/entities/user.entity';
import { UsersService } from '../src/modules/users/users.service';
import { createProject, http, setupApp, teardown, TestContext, userSession } from './helpers';

/** The superadmin alone manages the AI and creates projects; the other admins keep the rest. */
describe('Superadmin (e2e)', () => {
  let ctx: TestContext;
  let other: Awaited<ReturnType<typeof userSession>>;
  let superId: string;

  beforeAll(async () => {
    ctx = await setupApp();
    other = await userSession(ctx, UserRole.ADMIN);
    superId = (await ctx.ds.getRepository(User).findOneByOrFail({ superAdmin: true })).id;
  });
  afterAll(() => teardown(ctx));

  const admin = () => http(ctx.app, other.session);
  const superAdmin = () => http(ctx.app, ctx.admin);

  it('the session says who is the superadmin', async () => {
    expect((await superAdmin().get('/auth/me').expect(200)).body.superAdmin).toBe(true);
    expect((await admin().get('/auth/me').expect(200)).body.superAdmin).toBe(false);
  });

  it('another admin cannot reach the AI management', async () => {
    for (const url of ['/ai-admin/overview', '/ai-admin/settings', '/ai-admin/topups'])
      expect((await admin().get(url)).status).toBe(403);
    expect((await admin().patch('/ai-admin/settings').send({ aiRankingMinDocs: 5 })).status).toBe(
      403,
    );
    await superAdmin().get('/ai-admin/overview').expect(200);
  });

  it('another admin cannot create a project but still manages the existing ones', async () => {
    const body = { name: 'Projeto do admin', nickname: 'Do admin' };
    expect((await admin().post('/projects').send(body)).status).toBe(403);
    const project = await createProject(ctx);
    await admin().get(`/projects/${project.id}`).expect(200);
    await admin().patch(`/projects/${project.id}`).send({ nickname: 'Renomeado' }).expect(200);
  });

  it('another admin edits a document type but not its AI pre-review settings', async () => {
    const created = await admin()
      .post('/catalog/deliverable-types')
      .send({ code: 'SUPADM', name: 'Documento do admin' })
      .expect(201);
    expect(created.body.aiReviewCapable).toBe(false);
    const id = created.body.id;
    await admin()
      .patch(`/catalog/deliverable-types/${id}`)
      .send({ name: 'Outro nome' })
      .expect(200);
    const turnOn = {
      aiReviewCapable: true,
      aiFileExtensions: ['pdf'],
      aiDocumentDescription: 'Documento em PDF.',
    };
    expect((await admin().patch(`/catalog/deliverable-types/${id}`).send(turnOn)).status).toBe(403);
    expect(
      (
        await admin()
          .post('/catalog/deliverable-types')
          .send({ code: 'SUPAD2', name: 'Com IA', ...turnOn })
      ).status,
    ).toBe(403);
    expect((await admin().get(`/catalog/deliverable-types/${id}/ai-impact`)).status).toBe(403);
    await superAdmin().get(`/catalog/deliverable-types/${id}/ai-impact`).expect(200);
    await superAdmin().patch(`/catalog/deliverable-types/${id}`).send(turnOn).expect(200);
  });

  it("another admin cannot touch the superadmin's account; the superadmin manages the others", async () => {
    expect((await admin().patch(`/users/${superId}`).send({ name: 'Outro' })).status).toBe(403);
    expect((await admin().patch(`/users/${superId}`).send({ active: false })).status).toBe(403);
    expect(
      (await admin().put(`/users/${superId}/password`).send({ password: 'NovaSenha12345' })).status,
    ).toBe(403);
    expect((await admin().post(`/users/${superId}/access-link`)).status).toBe(403);
    expect((await admin().delete(`/users/${superId}`)).status).toBe(403);

    const list = await admin().get('/users').expect(200);
    const rows = list.body.items as { id: string; superAdmin: boolean }[];
    expect(rows.find((u) => u.id === superId)?.superAdmin).toBe(true);
    expect(rows.find((u) => u.id === other.id)?.superAdmin).toBe(false);

    await superAdmin().patch(`/users/${other.id}`).send({ name: 'Admin renomeado' }).expect(200);
  });

  it('only a superadmin makes another superadmin, and only an admin can be one', async () => {
    const email = `novo-super-${Date.now()}@e2e.test`;
    const third = await userSession(ctx, UserRole.ADMIN);
    const asSuper = { name: 'Novo super', email, role: 'ADMIN', superAdmin: true };
    expect((await admin().post('/users').send(asSuper)).status).toBe(403);
    expect((await admin().patch(`/users/${third.id}`).send({ superAdmin: true })).status).toBe(403);
    // Even "false" is refused from a plain admin: only superadmins touch the flag.
    expect((await admin().patch(`/users/${third.id}`).send({ superAdmin: false })).status).toBe(
      403,
    );
    const pmo = { name: 'PMO super', email: `pmo-${email}`, role: 'PMO', superAdmin: true };
    expect((await superAdmin().post('/users').send(pmo)).status).toBe(400);

    const created = await superAdmin().post('/users').send(asSuper).expect(201);
    expect(created.body.user.superAdmin).toBe(true);
    const newId = created.body.user.id as string;
    // The new superadmin's account is out of reach of plain admins too.
    expect((await admin().patch(`/users/${newId}`).send({ name: 'Outro nome' })).status).toBe(403);

    // A superadmin promotes and demotes another admin; leaving ADMIN also ends it.
    await superAdmin().patch(`/users/${third.id}`).send({ superAdmin: true }).expect(200);
    // The change ends the promoted admin's sessions.
    expect((await http(ctx.app, third.session).get('/auth/me')).status).toBe(401);
    await superAdmin().patch(`/users/${third.id}`).send({ superAdmin: false }).expect(200);
    await superAdmin().patch(`/users/${newId}`).send({ role: 'PMO' }).expect(200);
    const repo = ctx.ds.getRepository(User);
    expect((await repo.findOneByOrFail({ id: newId })).superAdmin).toBe(false);

    // Nobody changes their own flag (there is always a superadmin left).
    const self = await superAdmin().patch(`/users/${superId}`).send({ superAdmin: false });
    expect(self.status).toBe(400);

    // The database refuses a superadmin outside the ADMIN role.
    await expect(repo.update(newId, { superAdmin: true })).rejects.toBeInstanceOf(QueryFailedError);
  });

  it('the last active superadmin is never demoted, deactivated or deleted', async () => {
    const repo = ctx.ds.getRepository(User);
    const users = ctx.app.get(UsersService);
    // Over HTTP the actor is always another active superadmin, so this only happens when two of
    // them remove each other at the same time. Here the actor is a superadmin not in the
    // database, to reach the check deterministically.
    const ghost: ClsUser = {
      id: randomUUID(),
      email: 'fantasma@e2e.test',
      name: 'Fantasma',
      role: UserRole.ADMIN,
      partnerId: null,
      superAdmin: true,
    };
    await repo.update({ superAdmin: true, id: Not(superId) }, { superAdmin: false });
    const last = { response: { errorCode: 'USER_LAST_SUPER_ADMIN' } };
    await expect(users.update(superId, { superAdmin: false }, ghost)).rejects.toMatchObject(last);
    await expect(users.update(superId, { active: false }, ghost)).rejects.toMatchObject(last);
    await expect(users.update(superId, { role: UserRole.PMO }, ghost)).rejects.toMatchObject(last);
    await expect(users.remove(superId, ghost)).rejects.toMatchObject(last);
    expect((await repo.findOneByOrFail({ id: superId })).superAdmin).toBe(true);
  });
});
