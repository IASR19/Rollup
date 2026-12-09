import { UserRole } from '../src/common/types/cls-user';
import {
  allKeys,
  createPartner,
  createProject,
  http,
  setupApp,
  teardown,
  TestContext,
  uploadSmall,
  userSession,
} from './helpers';

/** Gestão de IA (admin only): overview, effectiveness, rankings, settings, top-ups and topics. */
describe('AI admin (e2e)', () => {
  let ctx: TestContext;
  let adminId: string;
  const SECRET_KEYS = ['problem', 'premise', 'suggestion', 'location', 'summary'];

  beforeAll(async () => {
    ctx = await setupApp();
    [{ id: adminId }] = await ctx.ds.query(`SELECT id FROM users WHERE email = 'admin@e2e.test'`);
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  const admin = () => http(ctx.app, ctx.admin);

  function expectNoSecrets(body: unknown) {
    const keys = allKeys(body);
    for (const k of SECRET_KEYS) expect([k, keys.has(k)]).toEqual([k, false]);
  }

  /** A new activity type analysed by the AI (isolates each test through the `typeId` filter). */
  async function newType(code: string) {
    const created = await admin()
      .post('/catalog/deliverable-types')
      .send({ code, name: `Tipo ${code}` })
      .expect(201);
    await ctx.ds.query(
      `UPDATE deliverable_types SET ai_review_capable = true, ai_file_extensions = '{pdf}',
              ai_document_description = 'Documento em PDF.' WHERE id = $1`,
      [created.body.id],
    );
    return created.body.id as string;
  }

  /** A project whose only document is `typeId` (AI on), with `count` sites; returns its activities. */
  async function tasks(typeId: string, prefix: string, count: number, premises = true) {
    const project = await createProject(ctx);
    await admin()
      .put(`/projects/${project.id}/pipeline`)
      .send({ items: [{ deliverableTypeId: typeId, slaBusinessDays: 3 }] })
      .expect(200);
    if (premises) await addPremises(project.id);
    await admin()
      .post('/sites/import/commit')
      .send({
        projectId: project.id,
        rows: Array.from({ length: count }, (_, i) => ({
          line: i + 2,
          clientCode: `${prefix}-${i}`,
          siteCode: `${prefix}00${i}`,
          uf: 'SP',
        })),
      })
      .expect(200);
    const rows: { id: string }[] = await ctx.ds.query(
      `SELECT a.id FROM activities a JOIN sites s ON s.id = a.site_id
        WHERE a.project_id = $1 ORDER BY s.site_code`,
      [project.id],
    );
    expect(rows).toHaveLength(count);
    return { projectId: project.id, ids: rows.map((r) => r.id) };
  }

  async function addPremises(projectId: string) {
    const up = await uploadSmall(
      ctx,
      ctx.admin,
      { purpose: 'PREMISES', projectId },
      'premissas.pdf',
      Buffer.from('premissas'),
    );
    expect(up.status).toBe(200);
  }

  async function company(name: string) {
    const [row] = await ctx.ds.query(`INSERT INTO companies (name) VALUES ($1) RETURNING id`, [
      name,
    ]);
    return row.id as string;
  }

  async function topic(name: string, normalized: string) {
    const [row] = await ctx.ds.query(
      `INSERT INTO ai_finding_topics (name, normalized_name) VALUES ($1, $2) RETURNING id`,
      [name, normalized],
    );
    return row.id as string;
  }

  interface Seed {
    status?: 'DONE' | 'FAILED' | 'WAIVED' | 'QUEUED' | 'PROCESSING';
    errorCode?: string | null;
    partnerId?: string | null;
    companyId?: string | null;
    finishedAt?: string | null;
    autoDelivered?: boolean;
    findings?: { severity: 'IMPORTANT' | 'RECOMMENDED'; section?: string; topicId?: string }[];
    entries?: { cost: number; at?: string; model?: string; estimated?: boolean }[];
  }

  /** An analysis written straight to the database (as the worker would leave it). */
  async function review(activityId: string, s: Seed = {}) {
    const status = s.status ?? 'DONE';
    const [row] = await ctx.ds.query(
      `INSERT INTO ai_reviews (activity_id, revision, status, error_code, requested_by, requested_at,
                               finished_at, partner_id, company_id, auto_delivered, summary)
       VALUES ($1, 0, $2, $3, $4, now(), $5, $6, $7, $8, 'Resumo secreto do documento')
       RETURNING id`,
      [
        activityId,
        status,
        s.errorCode ?? null,
        adminId,
        s.finishedAt === undefined
          ? status === 'DONE'
            ? '2026-12-03T15:00:00Z'
            : null
          : s.finishedAt,
        s.partnerId ?? null,
        s.companyId ?? null,
        s.autoDelivered ?? false,
      ],
    );
    let position = 0;
    for (const f of s.findings ?? [])
      await ctx.ds.query(
        `INSERT INTO ai_review_findings (ai_review_id, position, severity, section, location, problem,
                                         premise, suggestion, topic_id)
         VALUES ($1, $2, $3, $4, 'aba Capa', 'Problema secreto.', 'Premissa secreta.',
                 'Sugestão secreta.', $5)`,
        [row.id, position++, f.severity, f.section ?? 'Capa', f.topicId ?? null],
      );
    for (const e of s.entries ?? [])
      await ctx.ds.query(
        `INSERT INTO ai_usage_entries (ai_review_id, model, input_tokens, output_tokens, cost_micro_usd,
                                       price_estimated, created_at)
         VALUES ($1, $2, 1000, 100, $3, $4, $5)`,
        [row.id, e.model ?? 'claude-opus-5-5', e.cost, e.estimated ?? false, e.at ?? new Date()],
      );
    return row.id as string;
  }

  const overview = async (month?: string) =>
    (
      await admin()
        .get(`/ai-admin/overview${month ? `?month=${month}` : ''}`)
        .expect(200)
    ).body;

  const day = (body: any, date: string) =>
    (body.dailySpend as { date: string; microUsd: number }[]).find((d) => d.date === date)!
      .microUsd;

  it('overview: balance, month spend, daily spend and the turn of the month in Brasília', async () => {
    const before = await overview('2026-12');
    const typeId = await newType('IAOVR');
    const { ids } = await tasks(typeId, 'OVR', 2);
    await review(ids[0], {
      finishedAt: '2027-01-01T02:30:00Z',
      entries: [
        { cost: 1_000_000, at: '2026-12-05T15:00:00Z' },
        // 23:30 of 31/12 in Brasília (already 1st of January in UTC): December.
        { cost: 500_000, at: '2027-01-01T02:30:00Z' },
      ],
    });
    await review(ids[1], {
      finishedAt: '2027-01-01T03:30:00Z',
      entries: [
        { cost: 2_000_000, at: '2026-11-30T12:00:00Z' },
        // 00:30 of 1/1 in Brasília: January.
        { cost: 700_000, at: '2027-01-01T03:30:00Z' },
      ],
    });
    await admin()
      .post('/ai-admin/topups')
      .send({ date: '2026-12-01', amountMicroUsd: 10_000_000, note: 'Cartão' })
      .expect(201);
    await admin()
      .post('/ai-admin/topups')
      .send({ date: '2026-12-02', amountMicroUsd: 5_000_000 })
      .expect(201);

    const after = await overview('2026-12');
    expect(after.month).toBe('2026-12');
    expect(after.model).toEqual({ id: 'claude-opus-5-5', label: 'Claude Opus 5.5' });
    expect(after.topupsMicroUsd - before.topupsMicroUsd).toBe(15_000_000);
    expect(after.spentTotalMicroUsd - before.spentTotalMicroUsd).toBe(4_200_000);
    expect(after.balanceMicroUsd).toBe(after.topupsMicroUsd - after.spentTotalMicroUsd);
    expect(after.balanceMicroUsd - before.balanceMicroUsd).toBe(10_800_000);
    expect(after.monthSpentMicroUsd - before.monthSpentMicroUsd).toBe(1_500_000);
    expect(after.monthCalls - before.monthCalls).toBe(2);
    expect(after.monthReviews - before.monthReviews).toBe(1);
    expect(after.dailySpend).toHaveLength(31);
    expect(after.dailySpend[0].date).toBe('2026-12-01');
    expect(after.dailySpend[30].date).toBe('2026-12-31');
    expect(day(after, '2026-12-05') - day(before, '2026-12-05')).toBe(1_000_000);
    expect(day(after, '2026-12-31') - day(before, '2026-12-31')).toBe(500_000);
    expect(after.byType).toContainEqual({
      typeId,
      typeName: 'Tipo IAOVR',
      microUsd: 1_500_000,
      reviews: 1,
    });
    expect(after.paceProjection.daysInMonth).toBe(31);
    expect(after.paceProjection.valueMicroUsd).toBe(
      after.paceProjection.elapsedDays === 0
        ? 0
        : Math.round((after.monthSpentMicroUsd / after.paceProjection.elapsedDays) * 31),
    );
    expectNoSecrets(after);

    const jan = await overview('2027-01');
    expect(jan.byType).toContainEqual({
      typeId,
      typeName: 'Tipo IAOVR',
      microUsd: 700_000,
      reviews: 1,
    });
    const nov = await overview('2026-11');
    expect(nov.byType).toContainEqual({
      typeId,
      typeName: 'Tipo IAOVR',
      microUsd: 2_000_000,
      reviews: 1,
    });
    expect(nov.dailySpend).toHaveLength(30);
    // The balance warning only exists for the current month.
    expect(nov.overBalanceMicroUsd).toBeNull();

    // The period filter of the effectiveness tab also reads São Paulo dates.
    const dec = await admin()
      .get(`/ai-admin/effectiveness?typeId=${typeId}&from=2026-12-01&to=2026-12-31`)
      .expect(200);
    expect(dec.body.items.map((i: any) => i.activityId)).toEqual([ids[0]]);
    const janEff = await admin()
      .get(`/ai-admin/effectiveness?typeId=${typeId}&from=2027-01-01&to=2027-01-31`)
      .expect(200);
    expect(janEff.body.items.map((i: any) => i.activityId)).toEqual([ids[1]]);

    // Default month: the current one in Brasília.
    const current = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    expect((await overview()).month).toBe(current.slice(0, 7));
    expect((await admin().get('/ai-admin/overview?month=2026-13')).status).toBe(400);
  });

  it('pending projection: dated tasks to analyse until the end of the month; undated ones apart', async () => {
    // The projection only exists for the current month (Brasília), so the dates follow it.
    const month = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    })
      .format(new Date())
      .slice(0, 7);
    const [y, mo] = month.split('-').map(Number);
    const afterNext = `${mo >= 11 ? y + 1 : y}-${String(((mo + 1) % 12) + 1).padStart(2, '0')}-01`;
    const typeId = await newType('IAPEN');
    // Premises come last: until then the pre-review is not required for these tasks.
    const { projectId, ids } = await tasks(typeId, 'PEN', 6, false);
    // ids[1] keeps no date at all.
    const [dated, , notApplicable, later, done, unreadable] = ids;
    await ctx.ds.query(
      `UPDATE activities SET planned_date = NULL, replanned_date = NULL, sla_due_date = NULL
        WHERE id = ANY($1)`,
      [ids],
    );
    await ctx.ds.query(`UPDATE activities SET planned_date = $2 WHERE id = $1`, [
      dated,
      `${month}-20`,
    ]);
    await ctx.ds.query(
      `UPDATE activities SET planned_date = $2, state = 'NOT_APPLICABLE' WHERE id = $1`,
      [notApplicable, `${month}-10`],
    );
    await ctx.ds.query(
      `UPDATE activities SET planned_date = $2, replanned_date = $3 WHERE id = $1`,
      [later, `${month}-01`, afterNext],
    );
    await ctx.ds.query(`UPDATE activities SET sla_due_date = $2 WHERE id = ANY($1)`, [
      [done, unreadable],
      `${month}-02`,
    ]);
    // History of the type: one analysis of US$ 0,30 in the last 90 days.
    await review(done, {
      finishedAt: new Date(Date.now() - 40 * 86_400_000).toISOString(),
      entries: [{ cost: 300_000, at: '2026-10-01T12:00:00Z' }],
    });
    // The executor may ask again after an unreadable file: still pending.
    await review(unreadable, {
      status: 'FAILED',
      errorCode: 'FILE_UNREADABLE',
      finishedAt: '2026-10-02T12:00:00Z',
    });

    const before = await overview(month);
    expect(before.pendingProjection.valueMicroUsd).not.toBeNull();
    await addPremises(projectId);
    const after = await overview(month);
    expect(after.pendingProjection.docs - before.pendingProjection.docs).toBe(2);
    expect(after.pendingProjection.undatedDocs - before.pendingProjection.undatedDocs).toBe(1);
    expect(after.pendingProjection.valueMicroUsd - before.pendingProjection.valueMicroUsd).toBe(
      600_000,
    );

    // Another month has no pending projection: today's queue says nothing about it.
    const past = await overview(`${y - 1}-${String(mo).padStart(2, '0')}`);
    expect(past.pendingProjection).toEqual({ valueMicroUsd: null, docs: 0, undatedDocs: 0 });
    expect(past.overBalanceMicroUsd).toBeNull();
  });

  it('a model without price shows up until the admin registers it; settings validation', async () => {
    const typeId = await newType('IAPRC');
    const { ids } = await tasks(typeId, 'PRC', 1);
    await review(ids[0], {
      entries: [
        { cost: 1_234, at: '2026-12-04T12:00:00Z', model: 'claude-opus-5', estimated: true },
      ],
    });
    const view = await overview('2026-12');
    expect(view.unpricedModels).toEqual(['claude-opus-5']);
    expect(view.estimatedEntries).toBeGreaterThanOrEqual(1);

    const settings = await admin().get('/ai-admin/settings').expect(200);
    expect(settings.body).toMatchObject({
      model: 'claude-opus-5-5',
      models: [
        { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
        { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      ],
      usdBrlRate: null,
      rankingMinDocs: 3,
    });
    expect(settings.body.prices['claude-opus-5-5']).toEqual({
      inputMicroUsd: 4_000_000,
      cacheWriteMicroUsd: 5_000_000,
      cacheReadMicroUsd: 200_000,
      outputMicroUsd: 20_000_000,
    });
    const price = {
      inputMicroUsd: 5_000_000,
      cacheWriteMicroUsd: 6_250_000,
      cacheReadMicroUsd: 500_000,
      outputMicroUsd: 25_000_000,
    };
    const patched = await admin()
      .patch('/ai-admin/settings')
      .send({ prices: { ...settings.body.prices, 'claude-opus-5': price }, usdBrlRate: 5.25 })
      .expect(200);
    expect(patched.body.prices['claude-opus-5']).toEqual(price);
    expect(patched.body.usdBrlRate).toBe(5.25);
    const fixed = await overview('2026-12');
    expect(fixed.unpricedModels).toEqual([]);
    expect(fixed.usdBrlRate).toBe(5.25);
    const [audit] = await ctx.ds.query(
      `SELECT data FROM audit_logs WHERE action = 'ai_settings.update' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(audit.data.fields.sort()).toEqual(['prices', 'usdBrlRate']);

    // Not selectable (Haiku 5.5 is out of the list).
    const haiku = await admin().patch('/ai-admin/settings').send({ model: 'claude-haiku-5-5' });
    expect(haiku.status).toBe(400);
    expect(haiku.body.message).toBe('Este modelo não está disponível.');
    // The configured model must keep a price.
    const withoutOpus = Object.fromEntries(
      Object.entries(settings.body.prices as Record<string, unknown>).filter(
        ([k]) => k !== 'claude-opus-5-5',
      ),
    );
    const noPrice = await admin().patch('/ai-admin/settings').send({ prices: withoutOpus });
    expect(noPrice.status).toBe(400);
    expect(noPrice.body.message).toBe('Cadastre o preço do modelo escolhido.');
    for (const body of [
      { prices: { 'gpt-5': price } },
      { prices: { 'claude-x': { ...price, inputMicroUsd: -1 } } },
      { prices: { 'claude-x': { ...price, outputMicroUsd: 1.5 } } },
      { prices: { 'claude-x': { inputMicroUsd: 1 } } },
      { usdBrlRate: 0 },
      { usdBrlRate: 100 },
      { rankingMinDocs: 0 },
      { rankingMinDocs: 51 },
    ])
      expect([body, (await admin().patch('/ai-admin/settings').send(body)).status]).toEqual([
        body,
        400,
      ]);
    const sonnet = await admin()
      .patch('/ai-admin/settings')
      .send({ model: 'claude-sonnet-5-5', usdBrlRate: null })
      .expect(200);
    expect(sonnet.body).toMatchObject({ model: 'claude-sonnet-5-5', usdBrlRate: null });
    expect((await overview('2026-12')).model).toEqual({
      id: 'claude-sonnet-5-5',
      label: 'Claude Sonnet 5.5',
    });
    await admin().patch('/ai-admin/settings').send({ model: 'claude-opus-5-5' }).expect(200);
  });

  it('effectiveness: averages, % without suggestions, failed and waived; never the text', async () => {
    const typeId = await newType('IAEFE');
    const { ids } = await tasks(typeId, 'EFE', 6);
    const a = await company('Empresa EFE A');
    const exec = await createPartner(ctx, 'Executor EFE');
    const r1 = await review(ids[0], {
      partnerId: exec.id,
      companyId: a,
      finishedAt: '2026-12-03T12:00:00Z',
      findings: [{ severity: 'IMPORTANT' }, { severity: 'IMPORTANT' }, { severity: 'RECOMMENDED' }],
      entries: [{ cost: 400_000, at: '2026-12-03T11:00:00Z' }, { cost: 100_000 }],
    });
    await review(ids[1], {
      partnerId: exec.id,
      companyId: a,
      finishedAt: '2026-12-04T12:00:00Z',
      autoDelivered: true,
      entries: [{ cost: 200_000, at: '2026-12-04T11:00:00Z' }],
    });
    await review(ids[2], {
      finishedAt: '2026-12-05T12:00:00Z',
      findings: [{ severity: 'RECOMMENDED' }],
    });
    await review(ids[3], {
      status: 'FAILED',
      errorCode: 'AI_ERROR',
      finishedAt: '2026-12-06T12:00:00Z',
    });
    await review(ids[4], { status: 'WAIVED', finishedAt: '2026-12-07T12:00:00Z' });
    // Out of the period.
    await review(ids[5], { finishedAt: '2026-11-30T12:00:00Z' });

    const res = await admin()
      .get(`/ai-admin/effectiveness?typeId=${typeId}&from=2026-12-01&to=2026-12-31`)
      .expect(200);
    expect(res.body.summary).toEqual({
      docs: 3,
      avgFindings: 4 / 3,
      avgImportant: 2 / 3,
      zeroPct: 1 / 3,
      failed: 1,
      waived: 1,
    });
    expect(res.body.total).toBe(3);
    expect(res.body.items.map((i: any) => i.activityId)).toEqual([ids[2], ids[1], ids[0]]);
    expect(res.body.items[2]).toEqual({
      aiReviewId: r1,
      activityId: ids[0],
      siteCode: 'EFE000',
      typeName: 'Tipo IAEFE',
      revision: 0,
      partnerName: 'Executor EFE',
      companyName: 'Empresa EFE A',
      finishedAt: '2026-12-03T12:00:00.000Z',
      important: 2,
      recommended: 1,
      autoDelivered: false,
      costMicroUsd: 500_000,
    });
    expect(res.body.items[1]).toMatchObject({
      autoDelivered: true,
      important: 0,
      costMicroUsd: 200_000,
    });
    expect(res.body.items[0]).toMatchObject({
      partnerName: null,
      companyName: null,
      costMicroUsd: 0,
    });
    // The only `summary` is the numeric block checked above (the response shape of the plan);
    // nothing else carries a key of the suggestions or of the analysis summary.
    const { summary: stats, ...rest } = res.body;
    expect(
      Object.values(stats as Record<string, unknown>).every((v) => typeof v === 'number'),
    ).toBe(true);
    expectNoSecrets(rest);

    const page = await admin()
      .get(
        `/ai-admin/effectiveness?typeId=${typeId}&from=2026-12-01&to=2026-12-31&pageSize=2&page=2`,
      )
      .expect(200);
    expect(page.body).toMatchObject({ total: 3, page: 2, pageSize: 2 });
    expect(page.body.items.map((i: any) => i.activityId)).toEqual([ids[0]]);

    const none = await admin()
      .get(`/ai-admin/effectiveness?typeId=${typeId}&from=2026-12-01&to=2026-12-31&companyId=none`)
      .expect(200);
    expect(none.body.items.map((i: any) => i.activityId)).toEqual([ids[2]]);
    expect(none.body.summary).toMatchObject({ docs: 1, failed: 1, waived: 1 });
    const byPartner = await admin()
      .get(
        `/ai-admin/effectiveness?typeId=${typeId}&from=2026-12-01&to=2026-12-31&partnerId=${exec.id}&companyId=${a}`,
      )
      .expect(200);
    expect(byPartner.body.summary).toEqual({
      docs: 2,
      avgFindings: 1.5,
      avgImportant: 1,
      zeroPct: 0.5,
      failed: 0,
      waived: 0,
    });
    expect((await admin().get(`/ai-admin/effectiveness?companyId=nope`)).status).toBe(400);
  });

  it('rankings of people: minimum of documents, and the company at the time of the analysis', async () => {
    const typeId = await newType('IARNK');
    const { ids } = await tasks(typeId, 'RNK', 8);
    const a = await company('Empresa RNK A');
    const b = await company('Empresa RNK B');
    const x = await createPartner(ctx, 'Executor X');
    const y = await createPartner(ctx, 'Executor Y');
    const z = await createPartner(ctx, 'Executor Z');
    await ctx.ds.query(`UPDATE partners SET company_id = $2 WHERE id = ANY($1)`, [
      [x.id, y.id, z.id],
      a,
    ]);
    const imp = { severity: 'IMPORTANT' as const };
    const rec = { severity: 'RECOMMENDED' as const };
    // X: 2 important per document; Y: none (one recommended); Z: 1 important per document.
    for (const id of ids.slice(0, 3))
      await review(id, { partnerId: x.id, companyId: a, findings: [imp, imp] });
    await review(ids[3], { partnerId: y.id, companyId: a, findings: [rec] });
    await review(ids[4], { partnerId: y.id, companyId: a });
    await review(ids[5], { partnerId: y.id, companyId: a });
    await review(ids[6], { partnerId: z.id, companyId: a, findings: [imp] });
    await review(ids[7], { partnerId: z.id, companyId: a, findings: [imp] });
    // X moves to company B afterwards: the history stays in A.
    await ctx.ds.query(`UPDATE partners SET company_id = $2 WHERE id = $1`, [x.id, b]);

    const q = `typeId=${typeId}&from=2026-12-01&to=2026-12-31`;
    const worst = await admin()
      .get(`/ai-admin/rankings?kind=worst&${q}&companyId=${a}`)
      .expect(200);
    expect(worst.body.minDocs).toBe(3);
    expect(worst.body.excluded).toBe(1);
    expect(worst.body.items.map((i: any) => i.partnerName)).toEqual(['Executor X', 'Executor Y']);
    expect(worst.body.items[0]).toEqual({
      partnerId: x.id,
      partnerName: 'Executor X',
      companyName: 'Empresa RNK A',
      docs: 3,
      important: 6,
      recommended: 0,
      zeroDocs: 0,
      importantPerDoc: 2,
      recommendedPerDoc: 0,
      zeroPct: 0,
    });
    expectNoSecrets(worst.body);
    const best = await admin().get(`/ai-admin/rankings?kind=best&${q}&companyId=${a}`).expect(200);
    expect(best.body.items.map((i: any) => i.partnerName)).toEqual(['Executor Y', 'Executor X']);
    expect(best.body.items[0]).toMatchObject({ docs: 3, zeroDocs: 2, zeroPct: 2 / 3 });
    const inB = await admin().get(`/ai-admin/rankings?kind=worst&${q}&companyId=${b}`).expect(200);
    expect(inB.body).toEqual({ items: [], excluded: 0, minDocs: 3 });
    // The executor filter does not apply to the people rankings.
    const ignored = await admin()
      .get(`/ai-admin/rankings?kind=worst&${q}&companyId=${a}&partnerId=${y.id}`)
      .expect(200);
    expect(ignored.body.items).toHaveLength(2);

    await admin().patch('/ai-admin/settings').send({ rankingMinDocs: 2 }).expect(200);
    const two = await admin().get(`/ai-admin/rankings?kind=worst&${q}&companyId=${a}`).expect(200);
    expect(two.body).toMatchObject({ excluded: 0, minDocs: 2 });
    expect(two.body.items.map((i: any) => i.partnerName)).toEqual([
      'Executor X',
      'Executor Z',
      'Executor Y',
    ]);
    await admin().patch('/ai-admin/settings').send({ rankingMinDocs: 3 }).expect(200);
    expect((await admin().get(`/ai-admin/rankings?kind=other`)).status).toBe(400);
  });

  it('rankings of topics; renaming to an existing name is refused; merge moves the findings', async () => {
    const typeId = await newType('IATOP');
    const { ids } = await tasks(typeId, 'TOP', 3);
    const disjuntor = await topic('Disjuntor fora', 'disjuntor fora');
    const bbu = await topic('Disjuntor da BBU', 'disjuntor da bbu');
    await review(ids[0], {
      findings: [
        { severity: 'IMPORTANT', topicId: disjuntor, section: 'Energia' },
        { severity: 'RECOMMENDED', topicId: disjuntor, section: 'Energia' },
      ],
    });
    await review(ids[1], {
      findings: [
        { severity: 'IMPORTANT', topicId: disjuntor, section: 'Energia' },
        { severity: 'RECOMMENDED', section: 'Capa' },
        { severity: 'IMPORTANT', topicId: bbu, section: 'Energia' },
      ],
    });
    await review(ids[2]);

    const q = `typeId=${typeId}&from=2026-12-01&to=2026-12-31`;
    const topics = await admin().get(`/ai-admin/rankings?kind=topics&${q}`).expect(200);
    expect(topics.body.totalDocs).toBe(3);
    expect(topics.body.items).toEqual([
      {
        topicId: disjuntor,
        topic: 'Disjuntor fora',
        section: 'Energia',
        occurrences: 3,
        docs: 2,
        docsPct: 2 / 3,
        important: 2,
      },
      {
        topicId: bbu,
        topic: 'Disjuntor da BBU',
        section: 'Energia',
        occurrences: 1,
        docs: 1,
        docsPct: 1 / 3,
        important: 1,
      },
      {
        topicId: null,
        topic: null,
        section: 'Capa',
        occurrences: 1,
        docs: 1,
        docsPct: 1 / 3,
        important: 0,
      },
    ]);
    expectNoSecrets(topics.body);

    const list = await admin().get('/ai-admin/topics').expect(200);
    expect(list.body.items.find((t: any) => t.id === disjuntor)).toMatchObject({
      name: 'Disjuntor fora',
      uses: 3,
    });
    expect(list.body.items.find((t: any) => t.id === bbu)).toMatchObject({ uses: 1 });
    expect(list.body.items.find((t: any) => t.id === bbu).lastUsedAt).toEqual(expect.any(String));

    // Only accents, case or spaces differ from another topic: 409, use merge.
    const taken = await admin().patch(`/ai-admin/topics/${bbu}`).send({ name: 'disjuntor  FORA' });
    expect(taken.status).toBe(409);
    expect(taken.body.message).toBe('Já existe um tema com esse nome — use Juntar');
    const accent = await admin().patch(`/ai-admin/topics/${bbu}`).send({ name: 'Dísjuntor fora' });
    expect(accent.status).toBe(409);
    // Renaming a topic to its own name with other casing is fine.
    const renamed = await admin()
      .patch(`/ai-admin/topics/${bbu}`)
      .send({ name: '  Disjuntor   da bbu ' })
      .expect(200);
    expect(renamed.body).toMatchObject({ id: bbu, name: 'Disjuntor da bbu' });
    const [rename] = await ctx.ds.query(
      `SELECT data FROM audit_logs WHERE action = 'ai_topic.rename' AND entity_id = $1`,
      [bbu],
    );
    expect(rename.data).toEqual({ from: 'Disjuntor da BBU', to: 'Disjuntor da bbu' });

    expect((await admin().post(`/ai-admin/topics/${bbu}/merge`).send({ intoId: bbu })).status).toBe(
      400,
    );
    const merged = await admin()
      .post(`/ai-admin/topics/${bbu}/merge`)
      .send({ intoId: disjuntor })
      .expect(200);
    expect(merged.body).toEqual({ intoId: disjuntor, moved: 1 });
    expect(
      await ctx.ds.query(`SELECT id FROM ai_finding_topics WHERE id = $1`, [bbu]),
    ).toHaveLength(0);
    const [{ n }] = await ctx.ds.query(
      `SELECT count(*)::int AS n FROM ai_review_findings WHERE topic_id = $1`,
      [disjuntor],
    );
    expect(n).toBe(4);
    const [merge] = await ctx.ds.query(
      `SELECT data FROM audit_logs WHERE action = 'ai_topic.merge' AND entity_id = $1`,
      [bbu],
    );
    expect(merge.data).toEqual({ intoId: disjuntor, moved: 1 });
    expect(
      (await admin().post(`/ai-admin/topics/${bbu}/merge`).send({ intoId: disjuntor })).status,
    ).toBe(404);
    expect((await admin().patch(`/ai-admin/topics/${bbu}`).send({ name: 'Outro' })).status).toBe(
      404,
    );
  });

  it('top-ups: list, delete with a reason (out of the list and of the balance, audited)', async () => {
    const created = await admin()
      .post('/ai-admin/topups')
      .send({ date: '2026-12-08', amountMicroUsd: 20_000_000, note: ' Crédito promocional ' })
      .expect(201);
    const id = created.body.id as string;
    const list = await admin().get('/ai-admin/topups').expect(200);
    expect(list.body.items[0]).toMatchObject({
      id,
      date: '2026-12-08',
      amountMicroUsd: 20_000_000,
      note: 'Crédito promocional',
      createdByName: 'Admin E2E',
    });
    expect(list.body.items[0].createdAt).toEqual(expect.any(String));
    expect(list.body.totalMicroUsd).toBe(
      (list.body.items as any[]).reduce((acc, t) => acc + t.amountMicroUsd, 0),
    );
    const before = await overview('2026-12');

    for (const body of [
      { date: '2026-12-08', amountMicroUsd: 0 },
      { date: '2026-12-08', amountMicroUsd: 1.5 },
      { date: '2026-12-08', amountMicroUsd: 1e12 + 1 },
      { date: '08/12/2026', amountMicroUsd: 1 },
      { date: '2026-12-08', amountMicroUsd: 1, note: 'x'.repeat(201) },
    ])
      expect([body, (await admin().post('/ai-admin/topups').send(body)).status]).toEqual([
        body,
        400,
      ]);

    expect((await admin().delete(`/ai-admin/topups/${id}`).send({})).status).toBe(400);
    expect((await admin().delete(`/ai-admin/topups/${id}`).send({ reason: 'ab' })).status).toBe(
      400,
    );
    await admin().delete(`/ai-admin/topups/${id}`).send({ reason: 'Lançada em dobro' }).expect(204);
    expect(
      (await admin().delete(`/ai-admin/topups/${id}`).send({ reason: 'Lançada em dobro' })).status,
    ).toBe(404);

    const after = await admin().get('/ai-admin/topups').expect(200);
    expect((after.body.items as any[]).map((t) => t.id)).not.toContain(id);
    expect(list.body.totalMicroUsd - after.body.totalMicroUsd).toBe(20_000_000);
    const view = await overview('2026-12');
    expect(before.balanceMicroUsd - view.balanceMicroUsd).toBe(20_000_000);
    const [row] = await ctx.ds.query(`SELECT deleted_reason FROM ai_credit_topups WHERE id = $1`, [
      id,
    ]);
    expect(row.deleted_reason).toBe('Lançada em dobro');
    const [audit] = await ctx.ds.query(
      `SELECT data FROM audit_logs WHERE action = 'ai_topup.delete' AND entity_id = $1`,
      [id],
    );
    expect(audit.data).toMatchObject({ reason: 'Lançada em dobro', amountMicroUsd: 20_000_000 });
    const [create] = await ctx.ds.query(
      `SELECT data FROM audit_logs WHERE action = 'ai_topup.create' AND entity_id = $1`,
      [id],
    );
    expect(create.data).toMatchObject({ date: '2026-12-08', amountMicroUsd: 20_000_000 });
  });

  it('is admin only: the executor gets 403', async () => {
    const partner = await createPartner(ctx);
    const exec = await userSession(ctx, UserRole.PARTNER, partner.id);
    for (const url of ['/ai-admin/overview', '/ai-admin/settings', '/ai-admin/topics'])
      expect([url, (await http(ctx.app, exec.session).get(url)).status]).toEqual([url, 403]);
  });
});
