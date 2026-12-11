import { UserRole } from '../src/common/types/cls-user';
import { MailService } from '../src/modules/mail/mail.service';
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

interface Folder {
  id: string;
  name: string;
  folders: number;
  files: number;
}
interface Doc {
  id: string;
  name: string;
  updatedBy: string | null;
  updatedAt: string;
}
interface Listing {
  project: { id: string; name: string };
  path: { id: string; name: string }[];
  folders: Folder[];
  files: Doc[];
}

describe("Executors linked to projects and the projects' Docs auxiliares (e2e)", () => {
  let ctx: TestContext;
  let project: Awaited<ReturnType<typeof createProject>>;
  let nickname: string;
  /** Linked to the project, no task in it. */
  let linked: { id: string; email: string; session: Session; partnerId: string };
  /** A task in the project, not linked. */
  let worker: { session: Session };
  /** Neither. */
  let outsider: { session: Session };
  let pmo: { session: Session };
  let otherTask: string;

  beforeAll(async () => {
    ctx = await setupApp();
    nickname = `Codinome ${Date.now()}`;
    project = await createProject(ctx, { confidential: true, nickname });
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [
        { line: 2, clientCode: 'AX-1', siteCode: 'AX001', uf: 'SP' },
        { line: 3, clientCode: 'AX-2', siteCode: 'AX002', uf: 'SP' },
      ],
    });
    const board = await admin.get(`/activities?projectId=${project.id}`).expect(200);
    const cards = board.body.items as { id: string; site: { siteCode: string } }[];
    const w = await createPartner(ctx);
    worker = await userSession(ctx, UserRole.PARTNER, w.id);
    await admin
      .post('/activities/assign')
      .send({
        projectId: project.id,
        activityIds: [cards.find((c) => c.site.siteCode === 'AX001')!.id],
        partnerId: w.id,
      })
      .expect(200);
    otherTask = cards.find((c) => c.site.siteCode === 'AX002')!.id;
    const l = await createPartner(ctx);
    linked = { ...(await userSession(ctx, UserRole.PARTNER, l.id)), partnerId: l.id };
    outsider = await userSession(ctx, UserRole.PARTNER, (await createPartner(ctx)).id);
    pmo = await userSession(ctx, UserRole.PMO);
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('links an executor to a project from the executor screen, and tells them', async () => {
    const admin = http(ctx.app, ctx.admin);
    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    const res = await admin
      .put(`/partners/${linked.partnerId}/projects`)
      .send({ projectIds: [project.id] })
      .expect(200);
    expect(res.body.projects.linked).toEqual([
      { id: project.id, name: project.name, active: true },
    ]);
    expect(res.body.projects.viaTasks).toEqual([]);
    // Saving the same set again changes nothing and tells nobody.
    await admin
      .put(`/partners/${linked.partnerId}/projects`)
      .send({ projectIds: [project.id] })
      .expect(200);
    const sent = mail.mock.calls.map(([m]) => m).filter((m) => m.to === linked.email);
    expect(sent).toHaveLength(1);
    // A confidential project reaches the executor by its nickname only.
    expect(sent[0].subject).toBe(`Rollup — Você agora tem acesso ao projeto ${nickname}`);
    expect(sent[0].text).not.toContain(project.name);
    mail.mockRestore();
    const bell = await http(ctx.app, linked.session).get('/notifications').expect(200);
    expect(bell.body.items[0]).toMatchObject({
      kind: 'PROJECT_ACCESS',
      link: `/parceiro/docs?projeto=${project.id}`,
    });

    // The list shows both ways in: linked by the admin, and through a task.
    const list = await admin.get('/partners').expect(200);
    const rows = list.body.items as {
      id: string;
      projects: { linked: unknown[]; viaTasks: { id: string }[] };
    }[];
    expect(rows.find((r) => r.id === linked.partnerId)!.projects.linked).toHaveLength(1);
    expect(rows.some((r) => r.projects.viaTasks.some((p) => p.id === project.id))).toBe(true);

    // Only the admin links; unknown projects are refused.
    await http(ctx.app, pmo.session)
      .put(`/partners/${linked.partnerId}/projects`)
      .send({ projectIds: [] })
      .expect(403);
    await http(ctx.app, linked.session)
      .put(`/partners/${linked.partnerId}/projects`)
      .send({ projectIds: [] })
      .expect(403);
    await admin
      .put(`/partners/${linked.partnerId}/projects`)
      .send({ projectIds: ['00000000-0000-4000-8000-000000000000'] })
      .expect(400);
  });

  it('a linked executor sees the project, never tasks that are not theirs', async () => {
    const mine = await http(ctx.app, linked.session).get('/activities/mine').expect(200);
    expect(mine.body.items).toEqual([]);
    await http(ctx.app, linked.session).get(`/activities/${otherTask}`).expect(404);
  });

  it("links executors from the project's settings: the others listed, each one told", async () => {
    const admin = http(ctx.app, ctx.admin);
    type Row = {
      id: string;
      linked: boolean;
      viaTasks: boolean;
      active: boolean;
      hasLogin: boolean;
    };
    const rowsOf = (body: unknown) =>
      new Map((body as { items: Row[] }).items.map((r) => [r.id, r]));
    const a = await createPartner(ctx);
    const b = await createPartner(ctx);
    const sb = await userSession(ctx, UserRole.PARTNER, b.id);
    const before = rowsOf((await admin.get(`/projects/${project.id}/executors`).expect(200)).body);
    expect(before.get(linked.partnerId)).toMatchObject({ linked: true, viaTasks: false });
    expect(before.get(a.id)).toMatchObject({
      linked: false,
      viaTasks: false,
      active: true,
      hasLogin: false,
    });
    expect(before.get(linked.partnerId)!.hasLogin).toBe(true);
    expect([...before.values()].some((r) => r.viaTasks)).toBe(true);
    // The PMO reads the list but does not link.
    await http(ctx.app, pmo.session).get(`/projects/${project.id}/executors`).expect(200);
    await http(ctx.app, pmo.session)
      .post(`/projects/${project.id}/executors`)
      .send({ partnerIds: [a.id] })
      .expect(403);

    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    // Already linked ones are kept and not told again.
    const res = await admin
      .post(`/projects/${project.id}/executors`)
      .send({ partnerIds: [a.id, b.id, linked.partnerId] })
      .expect(200);
    const after = rowsOf(res.body);
    expect(after.get(a.id)!.linked).toBe(true);
    expect(after.get(b.id)!.linked).toBe(true);
    const to = mail.mock.calls.map(([m]) => m.to);
    expect(to).toContain(sb.email);
    expect(to).not.toContain(linked.email);
    mail.mockRestore();
    const docs = await http(ctx.app, sb.session).get('/aux-docs/projects').expect(200);
    expect((docs.body.items as { id: string }[]).map((p) => p.id)).toContain(project.id);

    // Unknown or inactive executors are refused; an empty list is invalid.
    await admin
      .post(`/projects/${project.id}/executors`)
      .send({ partnerIds: ['00000000-0000-4000-8000-000000000000'] })
      .expect(400);
    await admin.post(`/projects/${project.id}/executors`).send({ partnerIds: [] }).expect(400);

    await admin.delete(`/projects/${project.id}/executors/${b.id}`).expect(204);
    await admin.delete(`/projects/${project.id}/executors/${a.id}`).expect(204);
    const gone = await http(ctx.app, sb.session).get('/aux-docs/projects').expect(200);
    expect((gone.body.items as { id: string }[]).map((p) => p.id)).not.toContain(project.id);
    await admin.get(`/projects/00000000-0000-4000-8000-000000000000/executors`).expect(404);
  });

  it('the admin organises folders; names are unique per folder, any case', async () => {
    const admin = http(ctx.app, ctx.admin);
    const templates = await admin
      .post('/aux-docs/folders')
      .send({ projectId: project.id, name: 'Templates' })
      .expect(201);
    await admin
      .post('/aux-docs/folders')
      .send({ projectId: project.id, name: 'templates' })
      .expect(409);
    await admin.post('/aux-docs/folders').send({ projectId: project.id, name: '../x' }).expect(400);
    // A dragged folder reuses what exists and creates the rest.
    const deep = await admin
      .post('/aux-docs/folders/path')
      .send({ projectId: project.id, path: ['TEMPLATES', 'Rev 1'] })
      .expect(200);
    const again = await admin
      .post('/aux-docs/folders/path')
      .send({ projectId: project.id, path: ['Templates', 'rev 1'] })
      .expect(200);
    expect(again.body.id).toBe(deep.body.id);
    const root = await admin.get(`/aux-docs/projects/${project.id}`).expect(200);
    expect((root.body as Listing).folders.map((f) => f.name)).toEqual(['Templates']);
    const inside = await admin
      .get(`/aux-docs/projects/${project.id}?folderId=${deep.body.id}`)
      .expect(200);
    expect((inside.body as Listing).path.map((p) => p.name)).toEqual(['Templates', 'Rev 1']);
    expect(templates.body.id).toBe((inside.body as Listing).path[0].id);

    // Nobody else organises.
    for (const s of [linked.session, pmo.session])
      await http(ctx.app, s)
        .post('/aux-docs/folders')
        .send({ projectId: project.id, name: 'Minha' })
        .expect(403);
  });

  it('documents: any type but programs, a new version replaces the namesake, admin only', async () => {
    const admin = http(ctx.app, ctx.admin);
    const root = (await admin.get(`/aux-docs/projects/${project.id}`)).body as Listing;
    const templates = root.folders[0].id;
    const target = { purpose: 'AUX_DOC', projectId: project.id, folderId: templates };
    // .docx is not in the deliverables' list of types, and still goes in here.
    const first = await uploadSmall(ctx, ctx.admin, target, 'Modelo.docx', Buffer.from('v1'));
    expect(first.status).toBe(200);
    const second = await uploadSmall(ctx, ctx.admin, target, 'modelo.DOCX', Buffer.from('v2'));
    expect(second.status).toBe(200);
    await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'AUX_DOC', projectId: project.id },
      'Premissas.pdf',
      Buffer.from('raiz'),
    );
    const exe = await uploadSmall(ctx, ctx.admin, target, 'setup.exe', Buffer.from('x'));
    expect(exe.status).toBe(400);
    for (const name of ['../../fora.pdf', 'pasta\\x.pdf', 'setup.exe.', 'nota..'])
      expect((await uploadSmall(ctx, ctx.admin, target, name, Buffer.from('x'))).status).toBe(400);

    const listing = (
      await admin.get(`/aux-docs/projects/${project.id}?folderId=${templates}`).expect(200)
    ).body as Listing;
    expect(listing.files).toHaveLength(1);
    expect(listing.files[0]).toMatchObject({
      id: second.body.id,
      name: 'modelo.DOCX',
      updatedBy: 'Admin E2E',
    });
    expect(new Date(listing.files[0].updatedAt).getTime()).toBeGreaterThan(0);
    const top = (await admin.get(`/aux-docs/projects/${project.id}`)).body as Listing;
    expect(top.folders[0]).toMatchObject({ name: 'Templates', files: 1, folders: 1 });
    expect(top.files.map((f) => f.name)).toEqual(['Premissas.pdf']);

    // Executors and the PMO never upload.
    for (const s of [linked.session, worker.session]) {
      const r = await uploadSmall(ctx, s, target, 'meu.pdf', Buffer.from('x'));
      expect(r.status).toBe(403);
    }
    const p = await uploadSmall(ctx, pmo.session, target, 'meu.pdf', Buffer.from('x'));
    expect(p.status).toBe(403);
  });

  it('who sees what: linked or with a task downloads; others get nothing', async () => {
    const tree = await http(ctx.app, ctx.admin)
      .get(`/aux-docs/projects/${project.id}/tree`)
      .expect(200);
    expect((tree.body.items as { path: string }[]).map((i) => i.path)).toEqual([
      'Premissas.pdf',
      'Templates/modelo.DOCX',
    ]);
    const fileId = (tree.body.items as { id: string }[])[0].id;

    for (const s of [linked.session, worker.session]) {
      const projects = await http(ctx.app, s).get('/aux-docs/projects').expect(200);
      expect(projects.body.items).toEqual([
        expect.objectContaining({ id: project.id, name: nickname, files: 2 }),
      ]);
      const listing = await http(ctx.app, s).get(`/aux-docs/projects/${project.id}`).expect(200);
      expect(JSON.stringify(listing.body)).not.toContain(project.name);
      expect((listing.body as Listing).files[0].updatedBy).toBe('Equipe Rollup');
      await http(ctx.app, s).get(`/aux-docs/projects/${project.id}/tree`).expect(200);
      await http(ctx.app, s).get(`/files/${fileId}/download`).expect(200);
    }

    const none = await http(ctx.app, outsider.session).get('/aux-docs/projects').expect(200);
    expect(none.body.items).toEqual([]);
    await http(ctx.app, outsider.session).get(`/aux-docs/projects/${project.id}`).expect(404);
    await http(ctx.app, outsider.session).get(`/aux-docs/projects/${project.id}/tree`).expect(404);
    await http(ctx.app, outsider.session).get(`/files/${fileId}/download`).expect(404);

    // The PMO reads every project, with the real names.
    const pmoList = await http(ctx.app, pmo.session).get('/aux-docs/projects').expect(200);
    expect(pmoList.body.items).toContainEqual(
      expect.objectContaining({ id: project.id, name: project.name }),
    );
    await http(ctx.app, pmo.session).get(`/files/${fileId}/download`).expect(200);
  });

  it('renames and deletes folders; unlinking takes the access away', async () => {
    const admin = http(ctx.app, ctx.admin);
    const top = (await admin.get(`/aux-docs/projects/${project.id}`)).body as Listing;
    const templates = top.folders[0].id;
    await admin
      .post('/aux-docs/folders')
      .send({ projectId: project.id, name: 'Premissas' })
      .expect(201);
    await admin.patch(`/aux-docs/folders/${templates}`).send({ name: 'premissas' }).expect(409);
    await admin.patch(`/aux-docs/folders/${templates}`).send({ name: 'Modelos' }).expect(200);
    await http(ctx.app, pmo.session).delete(`/aux-docs/folders/${templates}`).expect(403);

    const tree = (await admin.get(`/aux-docs/projects/${project.id}/tree`)).body as {
      items: { id: string; path: string }[];
    };
    const inside = tree.items.find((i) => i.path === 'Modelos/modelo.DOCX')!.id;
    await admin.delete(`/aux-docs/folders/${templates}`).expect(204);
    const after = (await admin.get(`/aux-docs/projects/${project.id}/tree`)).body as {
      items: { path: string }[];
    };
    expect(after.items.map((i) => i.path)).toEqual(['Premissas.pdf']);
    await admin.get(`/files/${inside}/download`).expect(404);
    await admin.get(`/aux-docs/projects/${project.id}?folderId=${templates}`).expect(404);

    await admin.put(`/partners/${linked.partnerId}/projects`).send({ projectIds: [] }).expect(200);
    await http(ctx.app, linked.session).get(`/aux-docs/projects/${project.id}`).expect(404);
    // The executor with a task keeps access through it.
    await http(ctx.app, worker.session).get(`/aux-docs/projects/${project.id}`).expect(200);

    // An inactive project leaves the executors' list.
    await admin.patch(`/projects/${project.id}`).send({ active: false }).expect(200);
    const gone = await http(ctx.app, worker.session).get('/aux-docs/projects').expect(200);
    expect(gone.body.items).toEqual([]);
    // Linking to an inactive project is refused on both screens: the executor could not see it.
    await admin
      .post(`/projects/${project.id}/executors`)
      .send({ partnerIds: [linked.partnerId] })
      .expect(400);
    await admin
      .put(`/partners/${linked.partnerId}/projects`)
      .send({ projectIds: [project.id] })
      .expect(400);
  });
});
