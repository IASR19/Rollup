import { UserRole } from '../src/common/types/cls-user';
import {
  createPartner,
  createProject,
  http,
  setupApp,
  teardown,
  TestContext,
  userSession,
} from './helpers';

interface Card {
  id: string;
  site: { id: string; siteCode: string };
}

/** Controle de e-mail (superadmin) and "Sinalizar via e-mail" (admin), decision I109. */
describe('Controle de e-mail (e2e)', () => {
  let ctx: TestContext;
  let otherAdmin: Awaited<ReturnType<typeof userSession>>;

  beforeAll(async () => {
    ctx = await setupApp();
    otherAdmin = await userSession(ctx, UserRole.ADMIN);
  });
  afterAll(() => teardown(ctx));

  const superAdmin = () => http(ctx.app, ctx.admin);
  const admin = () => http(ctx.app, otherAdmin.session);

  /** A project with two sites (all steps), the first site to `a`, the second to `b`. */
  async function demand() {
    const project = await createProject(ctx, { name: `Vivo Sirius ${Date.now()}` });
    await superAdmin()
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [
          {
            line: 2,
            clientCode: 'CE588624',
            siteCode: 'CEIIP',
            uf: 'CE',
            name: 'INDEPENDÊNCIA',
            city: 'Independência',
          },
          {
            line: 3,
            clientCode: 'CE588630',
            siteCode: 'CEXXB',
            uf: 'CE',
            name: 'LINHA BASE',
            city: 'Morada Nova',
          },
        ],
      })
      .expect(200);
    const cards = (await superAdmin().get(`/activities?projectId=${project.id}`).expect(200)).body
      .items as Card[];
    const a = await createPartner(ctx, 'Executor A');
    const b = await createPartner(ctx, 'Executor B');
    const of = (code: string) => cards.filter((c) => c.site.siteCode === code).map((c) => c.id);
    for (const [partner, ids] of [
      [a, of('CEIIP')],
      [b, of('CEXXB')],
    ] as const)
      await superAdmin()
        .post('/activities/assign')
        .send({ projectId: project.id, activityIds: ids, partnerId: partner.id })
        .expect(200);
    return { project, cards, a, b, of };
  }

  it('only the superadmin manages the templates; the default one shows until saved', async () => {
    const project = await createProject(ctx);
    for (const url of ['/email-templates', `/email-templates/${project.id}`])
      expect((await admin().get(url)).status).toBe(403);
    expect((await admin().put(`/email-templates/${project.id}`).send({})).status).toBe(403);

    const list = await superAdmin().get('/email-templates').expect(200);
    expect(list.body.items).toContainEqual({
      id: project.id,
      name: project.name,
      active: true,
      custom: false,
      customKinds: [],
    });
    const fresh = await superAdmin().get(`/email-templates/${project.id}`).expect(200);
    expect(fresh.body).toMatchObject({
      custom: false,
      subject: '[{projeto}] Demanda de {documento} - Site {site}',
      cc: [],
    });
    expect(fresh.body.columns).toHaveLength(10);

    const tpl = {
      subject: '[Vivo Sirius] Demanda de {documento} - Site {site}',
      body: 'Prezado {executor},\n{tabela}',
      cc: ['Time1@Exemplo.test', 'time2@exemplo.test', 'time1@exemplo.test'],
      columns: ['SIGLA', 'CLIENT_CODE', 'DEADLINE'],
    };
    const saved = await superAdmin().put(`/email-templates/${project.id}`).send(tpl).expect(200);
    expect(saved.body).toMatchObject({
      custom: true,
      cc: ['time1@exemplo.test', 'time2@exemplo.test'],
      columns: tpl.columns,
    });
    // Saving again updates the same template.
    await superAdmin()
      .put(`/email-templates/${project.id}`)
      .send({ ...tpl, subject: 'Outro' })
      .expect(200);
    expect((await superAdmin().get(`/email-templates/${project.id}`)).body.subject).toBe('Outro');

    for (const bad of [
      { ...tpl, cc: ['não é e-mail'] },
      { ...tpl, columns: ['NOPE'] },
      { ...tpl, columns: ['SIGLA', 'SIGLA'] },
      { ...tpl, columns: [] },
      { ...tpl, subject: '' },
    ])
      expect((await superAdmin().put(`/email-templates/${project.id}`).send(bad)).status).toBe(400);
    expect(
      (await superAdmin().get('/email-templates/00000000-0000-4000-8000-000000000000')).status,
    ).toBe(404);
  });

  it('the report to the client is a template of its own, with its recipients', async () => {
    const project = await createProject(ctx);
    const url = `/email-templates/${project.id}?kind=CLIENT_REPORT`;
    const fresh = await superAdmin().get(url).expect(200);
    expect(fresh.body).toMatchObject({ kind: 'CLIENT_REPORT', custom: false, to: [], cc: [] });
    expect(fresh.body.subject).toContain('Reporte diário');
    expect(fresh.body.columns).toEqual([
      'ACTIVITY',
      'SIGLA',
      'CLIENT_CODE',
      'CITY_UF',
      'KIND',
      'TECHNOLOGIES',
      'META_PLAN',
      'SENT_DATE',
      'SEND',
    ]);
    expect(fresh.body.defaults.columns).toEqual(fresh.body.columns);

    const report = {
      subject: 'Reporte {data}',
      body: 'Prezados,\n{tabela}',
      to: ['Cliente@Vivo.test', 'cliente@vivo.test'],
      cc: ['time@exemplo.test'],
      columns: ['SIGLA', 'SENT_DATE'],
    };
    const saved = await superAdmin().put(url).send(report).expect(200);
    expect(saved.body).toMatchObject({
      kind: 'CLIENT_REPORT',
      custom: true,
      to: ['cliente@vivo.test'],
      columns: ['SIGLA', 'SENT_DATE'],
    });
    // The demand stays the default one, and takes no recipient list (it goes to the executor).
    const demandUrl = `/email-templates/${project.id}`;
    expect((await superAdmin().get(demandUrl).expect(200)).body).toMatchObject({
      kind: 'DEMAND',
      custom: false,
    });
    const demand = await superAdmin()
      .put(demandUrl)
      .send({ subject: 'D', body: '{tabela}', to: ['x@y.test'], cc: [], columns: ['SIGLA'] })
      .expect(200);
    expect(demand.body.to).toEqual([]);
    expect((await superAdmin().get(url)).body.subject).toBe('Reporte {data}');
    const list = await superAdmin().get('/email-templates').expect(200);
    expect(list.body.items).toContainEqual(
      expect.objectContaining({
        id: project.id,
        custom: true,
        customKinds: ['CLIENT_REPORT', 'DEMAND'],
      }),
    );

    // Each kind takes only its own columns; an unknown kind is refused.
    for (const [target, bad] of [
      [url, { ...report, columns: ['VALUE'] }],
      [url, { ...report, to: ['não é e-mail'] }],
      [demandUrl, { ...report, columns: ['META_PLAN'] }],
      [`/email-templates/${project.id}?kind=OTHER`, report],
    ] as const)
      expect((await superAdmin().put(target).send(bad)).status).toBe(400);
    expect((await superAdmin().get(`/email-templates/${project.id}?kind=OTHER`)).status).toBe(400);
  });

  it("builds one executor's demand, never another's, with the team in copy", async () => {
    const { project, cards, a, b, of } = await demand();
    const login = await userSession(ctx, UserRole.PARTNER, a.id);
    await superAdmin()
      .put(`/email-templates/${project.id}`)
      .send({
        subject: '[Vivo Sirius] Demanda de {documento} - Site {site}',
        body: 'Olá, {executor}.\n{tabela}',
        cc: ['time@exemplo.test'],
        columns: ['SIGLA', 'CLIENT_CODE', 'CITY_UF', 'DOCUMENT'],
      })
      .expect(200);

    // Every task of the project asked for, only A's come out.
    const all = cards.map((c) => c.id).join(',');
    const res = await admin()
      .get(`/email-signal/preview?partnerId=${a.id}&activityIds=${all}`)
      .expect(200);
    expect(res.body).toMatchObject({
      to: [login.email],
      cc: ['time@exemplo.test'],
      subject: `[Vivo Sirius] Demanda de ${project.pipeline.map((p) => p.name).join(' e ')} - Site CE588624`,
      count: of('CEIIP').length,
      executor: 'Executor A',
      missingRecipient: false,
    });
    expect(res.body.html).toContain('>Independência/CE<');
    expect(res.body.html).not.toContain('CEXXB');

    // B has no login: nobody in "Para", the screen warns.
    const bRes = await admin()
      .get(
        `/email-signal/preview?partnerId=${b.id}&siteIds=${cards.map((c) => c.site.id).join(',')}`,
      )
      .expect(200);
    expect(bRes.body).toMatchObject({ to: [], missingRecipient: true, count: of('CEXXB').length });
    expect(bRes.body.html).toContain('CEXXB');
    expect(bRes.body.html).not.toContain('CEIIP');

    // One step only, on the site list.
    const step = project.pipeline[0].id;
    const one = await admin()
      .get(
        `/email-signal/preview?partnerId=${b.id}&siteIds=${cards[0].site.id},${cards.at(-1)!.site.id}&projectDeliverableId=${step}`,
      )
      .expect(200);
    expect(one.body.count).toBe(1);

    const eml = await admin()
      .get(`/email-signal/eml?partnerId=${a.id}&activityIds=${of('CEIIP').join(',')}`)
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.on('data', (c: Buffer) => (data += c.toString()));
        r.on('end', () => cb(null, data));
      })
      .expect(200);
    expect(eml.headers['content-type']).toContain('message/rfc822');
    expect(eml.headers['content-disposition']).toBe('attachment; filename="CE588624.eml"');
    expect(eml.headers['cache-control']).toBe('no-store');
    expect(eml.body).toContain('X-Unsent: 1');
    expect(eml.body).toContain(`To: ${login.email}`);
    expect(eml.body).toContain('Cc: time@exemplo.test');
  });

  it('names a confidential project by its nickname and leaves finished work out by site', async () => {
    const project = await createProject(ctx, { confidential: true, nickname: 'Projeto Aurora' });
    await superAdmin()
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: [{ line: 2, clientCode: 'CF-1', siteCode: 'CF001', uf: 'SP' }],
      })
      .expect(200);
    const cards = (await superAdmin().get(`/activities?projectId=${project.id}`).expect(200)).body
      .items as Card[];
    const executor = await createPartner(ctx, 'Executor C');
    await superAdmin()
      .post('/activities/assign')
      .send({ projectId: project.id, activityIds: cards.map((c) => c.id), partnerId: executor.id })
      .expect(200);

    const byTask = await admin()
      .get(
        `/email-signal/preview?partnerId=${executor.id}&activityIds=${cards.map((c) => c.id).join(',')}`,
      )
      .expect(200);
    expect(byTask.body.subject).toBe(
      `[Projeto Aurora] Demanda de ${project.pipeline.map((p) => p.name).join(' e ')} - Site CF-1`,
    );
    expect(byTask.body.subject).not.toContain(project.name);

    // One step is not part of this site anymore: the e-mail by site leaves it out.
    await superAdmin()
      .put(`/activities/${cards[0].id}/flow`)
      .send({ status: 'NOT_APPLICABLE' })
      .expect(200);
    const bySite = await admin()
      .get(`/email-signal/preview?partnerId=${executor.id}&siteIds=${cards[0].site.id}`)
      .expect(200);
    expect(bySite.body.count).toBe(cards.length - 1);
    // The task itself can still be signalled on its own.
    const one = await admin()
      .get(`/email-signal/preview?partnerId=${executor.id}&activityIds=${cards[0].id}`)
      .expect(200);
    expect(one.body.count).toBe(1);
  });

  it('shows the agreed values and what this executor receives, warning when one is missing', async () => {
    const { project, a, of } = await demand();
    const setPrices = (cents: number[]) =>
      superAdmin()
        .put(`/projects/${project.id}/pipeline`)
        .send({
          items: project.pipeline.map((p, i) => ({
            deliverableTypeId: p.deliverableTypeId,
            slaBusinessDays: 5,
            priceCents: cents[i],
          })),
        })
        .expect(200);
    const preview = () =>
      admin()
        .get(`/email-signal/preview?partnerId=${a.id}&activityIds=${of('CEIIP').join(',')}`)
        .expect(200);

    // Default template: the demand, the agreed values and the total for this executor.
    await setPrices([24000, 0]);
    const partial = await preview();
    expect(partial.body.missingPrice).toBe(true);
    expect(partial.body.html).toContain('<strong>R$ 240,00 + valor a definir</strong>');

    await setPrices([24000, 3000]);
    const full = await preview();
    expect(full.body.missingPrice).toBe(false);
    expect(full.body.html).toContain('Valores acordados por documento');
    expect(full.body.html).toContain(`>${project.pipeline[1].name}<`);
    expect(full.body.html).toContain('>R$\u00a030,00<');
    expect(full.body.html).toContain(
      'você vai receber <strong>R$ 270,00</strong> por esta demanda',
    );
  });

  it('daily report to the client: only what was not reported yet, without values', async () => {
    const { project } = await demand();
    // The demand's copy is for the executor's e-mail, never the report's.
    await superAdmin()
      .put(`/email-templates/${project.id}`)
      .send({ subject: 'x', body: '{tabela}', cc: ['demanda@exemplo.test'], columns: ['SIGLA'] })
      .expect(200);
    const board = (await superAdmin().get(`/activities?projectId=${project.id}`).expect(200)).body
      .items as {
      id: string;
      state: string;
      site: { siteCode: string };
      deliverable: { code: string };
    }[];
    const wr = (code: string) =>
      board.find((c) => c.site.siteCode === code && c.deliverable.code === 'PRE-SOLUCAO')!;
    for (const code of ['CEIIP', 'CEXXB'])
      await admin()
        .post(`/activities/${wr(code).id}/move`)
        .send({ to: 'SENT_TO_CLIENT', expectedState: wr(code).state })
        .expect(200);
    const R = '/email-signal/client-report';
    const ID = (code: string) => wr(code).id;
    const overview = async () =>
      (await admin().get(`${R}?projectId=${project.id}`).expect(200)).body as {
        pending: { id: string; siteCode: string }[];
        reports: { id: string; reportedAt: string; initial: boolean; count: number }[];
      };
    const pending = async () => (await overview()).pending.map((p) => p.siteCode).sort();
    const send = (path: string, body: object) =>
      admin()
        .post(`${R}/${path}`)
        .send({ projectId: project.id, ...body });
    const preview = (...codes: string[]) =>
      send('preview', { activityIds: codes.map(ID) }).expect(200);
    // CEXXB went to the client yesterday and was not reported: it adds up with today's.
    await ctx.ds.query(`UPDATE activities SET sent_at = sent_at - interval '1 day' WHERE id = $1`, [
      wr('CEXXB').id,
    ]);

    expect(await pending()).toEqual(['CEIIP', 'CEXXB']);
    const today = await preview('CEIIP');
    expect(today.body).toMatchObject({ count: 1, to: [], cc: [] });
    expect(today.body.subject).toMatch(
      /^\[Vivo Sirius \d+\] Reporte diário — 1 war room para análise — \d{2}\/\d{2}\/\d{4}$/,
    );
    expect(today.body.html).toContain('foi enviado para análise o seguinte war room:');
    expect(today.body.html).toContain('CEIIP');
    expect(today.body.html).not.toContain('CEXXB');
    expect(today.body.html).toContain('Meta plan');
    expect(today.body.html).toMatch(/<td[^>]*>WR<\/td>/);
    expect(today.body.html).toContain('Data real');
    expect(today.body.html).not.toContain('Valor');
    expect(today.body.html).toMatch(/<td[^>]*>Primeira entrega<\/td>/);

    // Once the client returned it, the same task goes back as a resend.
    await ctx.ds.query(
      `INSERT INTO activity_events (activity_id, project_id, site_id, partner_id, kind, from_state, to_state,
                                    revision, action, created_by)
       SELECT activity_id, project_id, site_id, partner_id, kind, from_state, to_state, revision,
              'CLIENT_RETURN', created_by
         FROM activity_events WHERE activity_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [wr('CEIIP').id],
    );
    const resend = await preview('CEIIP');
    expect(resend.body.html).toMatch(/<td[^>]*>Entrega de revisão<\/td>/);

    // The project's report template: recipients, copy, text and columns.
    await superAdmin()
      .put(`/email-templates/${project.id}?kind=CLIENT_REPORT`)
      .send({
        subject: 'Reporte {projeto} ({quantidade})',
        body: 'Prezados,\n{tabela}',
        to: ['cliente@vivo.test'],
        cc: ['time@exemplo.test'],
        columns: ['SIGLA', 'SENT_DATE'],
      })
      .expect(200);
    const custom = await preview('CEIIP');
    expect(custom.body).toMatchObject({ to: ['cliente@vivo.test'], cc: ['time@exemplo.test'] });
    expect(custom.body.subject).toMatch(/^Reporte Vivo Sirius \d+ \(1\)$/);
    expect(custom.body.html).toContain('Data real');
    expect(custom.body.html).not.toContain('Meta plan');

    // Reported: it leaves the next report, and what was left out stays.
    const first = (await send('mark', { activityIds: [ID('CEIIP')] }).expect(200)).body;
    expect(first.count).toBe(1);
    expect(await pending()).toEqual(['CEXXB']);
    expect((await overview()).reports).toEqual([{ ...first, initial: false }]);
    // Already reported, even along with a pending one: refused whole.
    await send('mark', { activityIds: [ID('CEIIP'), ID('CEXXB')] }).expect(409);
    expect(await pending()).toEqual(['CEXXB']);

    const draft = () =>
      admin()
        .get(`${R}/eml?projectId=${project.id}&reportId=${first.id}`)
        .buffer(true)
        .parse((r, cb) => {
          let data = '';
          r.on('data', (c: Buffer) => (data += c.toString()));
          r.on('end', () => cb(null, data));
        })
        .expect(200);
    const eml = await draft();
    expect(eml.headers['content-type']).toContain('message/rfc822');
    expect(eml.headers['content-disposition']).toMatch(
      /^attachment; filename="reporte-diario-\d{4}-\d{2}-\d{2}\.eml"$/,
    );
    expect(eml.body).toContain('X-Unsent: 1');
    expect(eml.body).toContain('To: cliente@vivo.test');
    expect(eml.body).toContain('Cc: time@exemplo.test');

    // A second report on the same day brings only what is new.
    const second = (await send('mark', { activityIds: [ID('CEXXB')] }).expect(200)).body;
    expect(await pending()).toEqual([]);
    expect((await overview()).reports.map((x) => x.id)).toEqual([second.id, first.id]);
    // Undone: its tasks wait again. Undoing it twice finds nothing.
    await send('undo', { reportId: second.id }).expect(200);
    await send('undo', { reportId: second.id }).expect(404);
    expect(await pending()).toEqual(['CEXXB']);
    // Returned by the client and sent again: waits for a report once more.
    await ctx.ds.query(`UPDATE activities SET sent_at = now() WHERE id = $1`, [ID('CEIIP')]);
    expect(await pending()).toEqual(['CEIIP', 'CEXXB']);

    // The past report is still the one that was made, byte by byte.
    expect((await draft()).body).toBe(eml.body);
    // Two people at once: only one report gets the task.
    const race = await Promise.all(
      [1, 2].map(() => send('mark', { activityIds: [ID('CEIIP')] }).then((x) => x)),
    );
    expect(race.map((x) => x.status).sort()).toEqual([200, 409]);
    await send('undo', { reportId: race.find((x) => x.status === 200)!.body.id }).expect(200);

    // Another project's report, an undone one and a malformed id.
    const { project: stranger } = await demand();
    await admin().get(`${R}/eml?projectId=${stranger.id}&reportId=${first.id}`).expect(404);
    await admin()
      .post(`${R}/undo`)
      .send({ projectId: stranger.id, reportId: first.id })
      .expect(404);
    await admin().get(`${R}/eml?projectId=${project.id}&reportId=${second.id}`).expect(404);
    await admin().get(`${R}/eml?projectId=${project.id}&reportId=x`).expect(400);
    await send('mark', { activityIds: [] }).expect(400);

    // Grouped by the site's goal, month by month (not by site code): CEXXB (02/2027) before CEIIP
    // (03/2027).
    const goals: { id: string; month: string }[] = await ctx.ds.query(
      `INSERT INTO targets (project_id, month) VALUES ($1, '2027-03'), ($1, '2027-02')
       ON CONFLICT (project_id, month) DO UPDATE SET month = EXCLUDED.month RETURNING id, month`,
      [project.id],
    );
    const goal = new Map(goals.map((g) => [g.month, g.id]));
    for (const [code, month] of [
      ['CEIIP', '2027-03'],
      ['CEXXB', '2027-02'],
    ])
      await ctx.ds.query(
        `UPDATE sites SET target_id = $3 WHERE project_id = $1 AND site_code = $2`,
        [project.id, code, goal.get(month)],
      );
    const byGoal = (await preview('CEIIP', 'CEXXB')).body.html as string;
    expect(byGoal.indexOf('CEXXB')).toBeGreaterThan(-1);
    expect(byGoal.indexOf('CEXXB')).toBeLessThan(byGoal.indexOf('CEIIP'));

    const pmo = await userSession(ctx, UserRole.PMO);
    await http(ctx.app, pmo.session).get(`${R}?projectId=${project.id}`).expect(403);
    await http(ctx.app, pmo.session)
      .post(`${R}/mark`)
      .send({ projectId: project.id, activityIds: [ID('CEIIP')] })
      .expect(403);
  });

  it('refuses what is not one demand, and the PMO', async () => {
    const { cards, a, of } = await demand();
    const other = await demand();
    const mixed = [...of('CEIIP'), ...other.of('CEIIP')];
    // Two projects: same executor in both.
    await superAdmin()
      .post('/activities/assign')
      .send({ projectId: other.project.id, activityIds: other.of('CEIIP'), partnerId: a.id })
      .expect(200);
    expect(
      (await admin().get(`/email-signal/preview?partnerId=${a.id}&activityIds=${mixed.join(',')}`))
        .status,
    ).toBe(400);
    // Nothing of this executor among the tasks.
    expect(
      (
        await admin().get(
          `/email-signal/preview?partnerId=${a.id}&activityIds=${of('CEXXB').join(',')}`,
        )
      ).status,
    ).toBe(404);
    // Tasks and sites, or neither.
    const ids = cards.map((c) => c.id).join(',');
    expect(
      (
        await admin().get(
          `/email-signal/preview?partnerId=${a.id}&activityIds=${ids}&siteIds=${cards[0].site.id}`,
        )
      ).status,
    ).toBe(400);
    expect((await admin().get(`/email-signal/preview?partnerId=${a.id}`)).status).toBe(400);

    const pmo = await userSession(ctx, UserRole.PMO);
    for (const path of ['preview', 'eml'])
      expect(
        (
          await http(ctx.app, pmo.session).get(
            `/email-signal/${path}?partnerId=${a.id}&activityIds=${ids}`,
          )
        ).status,
      ).toBe(403);
    expect((await http(ctx.app, pmo.session).get('/email-templates')).status).toBe(403);
  });
});
