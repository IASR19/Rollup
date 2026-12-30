import { UserRole } from '../src/common/types/cls-user';
import { MailService } from '../src/modules/mail/mail.service';
import { PipelineSyncService } from '../src/modules/projects/pipeline-sync.service';
import {
  createPartner,
  createProject,
  http,
  setupApp,
  teardown,
  TestContext,
  userSession,
} from './helpers';

describe('Tasks first, executors later (e2e)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('creates tasks without executor and assigns them by selection on the board', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [
        { line: 2, clientCode: 'AT-1', siteCode: 'AT001', uf: 'SP' },
        { line: 3, clientCode: 'AT-2', siteCode: 'AT002', uf: 'RJ' },
      ],
    });

    // Every step of every site exists, nobody assigned yet.
    const board = await admin.get(`/activities?projectId=${project.id}`).expect(200);
    const cards = board.body.items as {
      id: string;
      partner: unknown;
      site: { siteCode: string };
      deliverable: { name: string };
    }[];
    expect(cards).toHaveLength(2 * project.pipeline.length);
    expect(cards.every((c) => c.partner === null)).toBe(true);
    expect(board.body.unassigned).toBe(cards.length);

    const diego = await createPartner(ctx);
    const lia = await createPartner(ctx);
    const d = await userSession(ctx, UserRole.PARTNER, diego.id);
    const pick = cards.filter((c) => c.site.siteCode === 'AT001').map((c) => c.id);
    const mail = jest.spyOn(ctx.app.get(MailService), 'send');
    const res = await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: pick, partnerId: diego.id })
      .expect(200);
    expect(res.body).toMatchObject({ updated: pick.length, skipped: 0 });

    const after = await admin.get(`/activities?projectId=${project.id}`).expect(200);
    expect(after.body.unassigned).toBe(cards.length - pick.length);
    // The counter ignores the executor filter (it is shown next to it).
    const filtered = await admin.get(`/activities?projectId=${project.id}&partnerId=${diego.id}`);
    expect(filtered.body.items).toHaveLength(pick.length);
    expect(filtered.body.unassigned).toBe(cards.length - pick.length);
    // The PMO reads the same board, counter included.
    const pmo = await userSession(ctx, UserRole.PMO);
    const read = await http(ctx.app, pmo.session)
      .get(`/activities?projectId=${project.id}`)
      .expect(200);
    expect(read.body.unassigned).toBe(cards.length - pick.length);

    // The executor sees exactly what was assigned, and was told in-app.
    const mine = await http(ctx.app, d.session).get('/activities/mine').expect(200);
    expect((mine.body.items as { id: string }[]).map((c) => c.id).sort()).toEqual([...pick].sort());
    const bell = await http(ctx.app, d.session).get('/notifications').expect(200);
    const told = (bell.body as { items: { title: string; body: string; link: string }[] }).items[0];
    expect(told.title).toBe(`${pick.length} tarefas atribuídas a você`);
    expect(told.body).toContain(`${pick.length} novas tarefas foram atribuídas a você`);
    for (const c of cards.filter((c) => pick.includes(c.id)))
      expect(told.body).toContain(`AT001 · ${c.deliverable.name}`);
    expect(told.link).toBe('/parceiro');
    // ...and by e-mail, with the same list.
    const sent = mail.mock.calls.map(([m]) => m).filter((m) => m.to === d.email);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe(`Rollup — ${pick.length} tarefas atribuídas a você`);
    expect(sent[0].text).toContain('AT001 · ');

    // Reassign one task, then take the executor away from another.
    const l = await userSession(ctx, UserRole.PARTNER, lia.id);
    await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [pick[0]], partnerId: lia.id })
      .expect(200);
    // One task: the message names it and links straight to it.
    const liaBell = await http(ctx.app, l.session).get('/notifications').expect(200);
    expect(liaBell.body.items[0]).toMatchObject({
      kind: 'ASSIGNED',
      title: expect.stringMatching(/^Tarefa atribuída a você: AT001 · /),
      link: `/parceiro/atividades/${pick[0]}`,
    });
    const liaMail = mail.mock.calls
      .map(([m]) => m)
      .find((m) => m.to === l.email && m.subject.includes('Tarefa atribuída'));
    expect(liaMail?.text).toContain(`/parceiro/atividades/${pick[0]}`);
    const before = mail.mock.calls.length;
    await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [pick[1]], partnerId: null })
      .expect(200);
    // Taking the executor away sends nothing.
    expect(mail.mock.calls.length).toBe(before);
    mail.mockRestore();
    const one = await admin.get(`/activities/${pick[0]}`).expect(200);
    expect(one.body.partner.id).toBe(lia.id);
    const history = await ctx.ds.query(
      `SELECT data FROM activity_events WHERE activity_id = $1 AND kind = 'ASSIGN' ORDER BY created_at`,
      [pick[0]],
    );
    expect(history.map((h: any) => [h.data.from, h.data.to])).toEqual([
      [null, diego.id],
      [diego.id, lia.id],
    ]);
    expect((await admin.get(`/activities/${pick[1]}`)).body.partner).toBeNull();

    // Delivered work keeps its executor.
    await ctx.ds.query(`UPDATE activities SET state = 'DELIVERED' WHERE id = $1`, [pick[0]]);
    const locked = await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [pick[0]], partnerId: diego.id })
      .expect(200);
    expect(locked.body).toMatchObject({ updated: 0, skipped: 1 });

    // Tasks of another project are refused as a whole.
    const other = await createProject(ctx);
    await admin.post('/sites/import/commit').send({
      projectId: other.id,
      rows: [{ line: 2, clientCode: 'OT-1', siteCode: 'OT001', uf: 'SP' }],
    });
    const foreign = (await admin.get(`/activities?projectId=${other.id}`)).body.items[0].id;
    const mixed = await admin.post('/activities/assign').send({
      projectId: project.id,
      activityIds: [pick[2] ?? pick[1], foreign],
      partnerId: diego.id,
    });
    expect(mixed.status).toBe(400);

    // Admin only.
    await http(ctx.app, d.session)
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [pick[1]], partnerId: diego.id })
      .expect(403);
  });

  it('changes many planned dates at once, and while assigning (the executor is told the new ones)', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'DT-1', siteCode: 'DT001', uf: 'SP' }],
    });
    const load = async () =>
      (await admin.get(`/activities?projectId=${project.id}`)).body.items as {
        id: string;
        plannedDate: string | null;
        partner: { id: string } | null;
      }[];
    const [a, b] = (await load()).map((c) => c.id);
    const plannedOf = async (id: string) => (await load()).find((c) => c.id === id)!.plannedDate;
    const save = (dates: unknown[], projectId = project.id) =>
      admin.post('/activities/dates').send({ projectId, dates });

    const dates = [
      { activityId: a, plannedDate: '2027-03-10' },
      { activityId: b, plannedDate: '2027-03-20' },
    ];
    expect((await save(dates).expect(200)).body).toEqual({ updated: 2 });
    expect(await plannedOf(a)).toBe('2027-03-10');
    expect(await plannedOf(b)).toBe('2027-03-20');
    // The same sheet again changes nothing; only real changes go to the history.
    expect((await save(dates).expect(200)).body).toEqual({ updated: 0 });
    const events = await ctx.ds.query(
      `SELECT data FROM activity_events WHERE activity_id = $1 AND kind = 'DATES'`,
      [a],
    );
    expect(events).toHaveLength(1);
    expect(events[0].data.planned[1]).toBe('2027-03-10');

    // Invalid, repeated or cleared dates, and tasks of another project: refused as a whole.
    await save([{ activityId: a, plannedDate: '2027-02-31' }]).expect(400);
    await save([{ activityId: a, plannedDate: null }]).expect(400);
    await save([dates[0], dates[0]]).expect(400);
    const other = await createProject(ctx);
    await save([{ activityId: a, plannedDate: '2027-05-01' }], other.id).expect(400);
    expect(await plannedOf(a)).toBe('2027-03-10');

    // Assigning with a new date: both saved, and the notice carries the new deadline.
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    const assign = (extra: object) =>
      admin
        .post('/activities/assign')
        .send({ projectId: project.id, activityIds: [a], partnerId: partner.id, ...extra });
    await assign({ dates: [{ activityId: b, plannedDate: '2027-04-01' }] }).expect(400);
    const res = await assign({ dates: [{ activityId: a, plannedDate: '2027-04-15' }] }).expect(200);
    expect(res.body).toMatchObject({ updated: 1, datesUpdated: 1 });
    expect(await plannedOf(a)).toBe('2027-04-15');
    const bell = await http(ctx.app, p.session).get('/notifications').expect(200);
    expect(bell.body.items[0].body).toContain('prazo 15/04/2027');

    // Already theirs: only the date changes, and they are told it.
    const again = await assign({ dates: [{ activityId: a, plannedDate: '2027-04-22' }] }).expect(
      200,
    );
    expect(again.body).toMatchObject({ updated: 0, datesUpdated: 1 });
    const told = (await http(ctx.app, p.session).get('/notifications').expect(200)).body.items;
    expect(told).toHaveLength(2);
    expect(told[0].title).toMatch(/^Novo prazo: DT001 · /);
    expect(told[0].body).toContain('prazo 22/04/2027');

    // Delivered while the dialog was open: neither the executor nor the date changes.
    await ctx.ds.query(`UPDATE activities SET state = 'DELIVERED' WHERE id = $1`, [a]);
    const late = await assign({ dates: [{ activityId: a, plannedDate: '2027-06-01' }] }).expect(
      200,
    );
    expect(late.body).toMatchObject({ updated: 0, skipped: 1, datesUpdated: 0 });
    expect(await plannedOf(a)).toBe('2027-04-22');

    // Admin only.
    const pmo = await userSession(ctx, UserRole.PMO);
    for (const s of [p.session, pmo.session])
      await http(ctx.app, s)
        .post('/activities/dates')
        .send({ projectId: project.id, dates })
        .expect(403);
  });

  it('a step added to the pipeline starts without executor, even when the site has one', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'NW-1', siteCode: 'NW001', uf: 'SP' }],
    });
    const [siteId] = (await admin.get(`/sites/ids?projectId=${project.id}`)).body.ids as string[];
    const partner = await createPartner(ctx);
    await admin
      .post('/sites/bulk')
      .send({
        projectId: project.id,
        siteIds: [siteId],
        action: 'ASSIGN_PARTNER',
        partnerId: partner.id,
      })
      .expect(200);

    const types = (await admin.get('/catalog/deliverable-types')).body.items;
    const tssr = types.find((t: any) => t.code === 'TSSR');
    await admin
      .put(`/projects/${project.id}/pipeline`)
      .send({
        items: [
          ...project.pipeline.map((p) => ({
            deliverableTypeId: p.deliverableTypeId,
            slaBusinessDays: 5,
          })),
          { deliverableTypeId: tssr.id, slaBusinessDays: 3 },
        ],
      })
      .expect(200);
    const rows = await ctx.ds.query(
      `SELECT a.deliverable_type_id, a.partner_id FROM activities a WHERE a.site_id = $1 AND a.deleted_at IS NULL`,
      [siteId],
    );
    const added = rows.find((r: any) => r.deliverable_type_id === tssr.id);
    expect(added.partner_id).toBeNull();
    expect(rows.filter((r: any) => r.partner_id === partner.id)).toHaveLength(
      project.pipeline.length,
    );
  });
  it('the admin deletes tasks on the board: they never come back, paid ones stay', async () => {
    const project = await createProject(ctx);
    const admin = http(ctx.app, ctx.admin);
    await admin.post('/sites/import/commit').send({
      projectId: project.id,
      rows: [{ line: 2, clientCode: 'DL-1', siteCode: 'DL001', uf: 'SP' }],
    });
    const cards = (await admin.get(`/activities?projectId=${project.id}`)).body.items as {
      id: string;
      site: { id: string };
    }[];
    const [gone, paid] = cards.map((c) => c.id);
    const siteId = cards[0].site.id;
    const partner = await createPartner(ctx);
    const p = await userSession(ctx, UserRole.PARTNER, partner.id);
    await admin
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: [gone, paid], partnerId: partner.id })
      .expect(200);
    const issue = await admin
      .post('/issues')
      .send({ activityId: gone, title: 'Enviar ART', owner: 'PARTNER' })
      .expect(201);
    const [payout] = await ctx.ds.query(
      `INSERT INTO payouts (partner_id, month, paid_on, total_cents, items_count)
       VALUES ($1, '2026-11', '2026-11-30', 100, 1) RETURNING id`,
      [partner.id],
    );
    await ctx.ds.query(
      `INSERT INTO payout_items (payout_id, activity_id, amount_cents) VALUES ($1, $2, 100)`,
      [payout.id, paid],
    );

    // Admin only.
    const pmo = await userSession(ctx, UserRole.PMO);
    for (const s of [p.session, pmo.session])
      await http(ctx.app, s)
        .post('/activities/delete')
        .send({ projectId: project.id, activityIds: [gone] })
        .expect(403);

    const res = await admin
      .post('/activities/delete')
      .send({ projectId: project.id, activityIds: [gone, paid] })
      .expect(200);
    expect(res.body).toEqual({ deleted: 1, skipped: 1 });

    // Gone from the board, the task page and the executor's list; the paid one stays.
    const board = (await admin.get(`/activities?projectId=${project.id}`)).body.items as {
      id: string;
    }[];
    expect(board.map((c) => c.id)).not.toContain(gone);
    expect(board.map((c) => c.id)).toContain(paid);
    expect((await admin.get(`/activities/${gone}`)).status).toBe(404);
    const mine = (await http(ctx.app, p.session).get('/activities/mine')).body.items as {
      id: string;
    }[];
    expect(mine.map((c) => c.id)).toEqual([paid]);
    expect(JSON.stringify((await http(ctx.app, p.session).get('/notifications')).body)).toContain(
      'Tarefa excluída',
    );
    const [resolved] = await ctx.ds.query(`SELECT status, resolution FROM issues WHERE id = $1`, [
      issue.body.id,
    ]);
    expect(resolved).toEqual({ status: 'RESOLVED', resolution: 'Tarefa excluída pelo admin.' });

    // The pipeline sync does not create it again, and the row is kept (logical delete).
    await ctx.ds.transaction((m) => ctx.app.get(PipelineSyncService).syncSites(m, [siteId]));
    const rows = await ctx.ds.query(
      `SELECT deleted_at FROM activities
        WHERE site_id = $1 AND project_deliverable_id = (SELECT project_deliverable_id FROM activities WHERE id = $2)`,
      [siteId, gone],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].deleted_at).not.toBeNull();
    expect((await admin.get(`/activities?projectId=${project.id}`)).body.items).toHaveLength(
      cards.length - 1,
    );

    // Already deleted, or of another project: refused as a whole.
    const again = await admin
      .post('/activities/delete')
      .send({ projectId: project.id, activityIds: [gone] });
    expect(again.status).toBe(400);
  });
});
