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

type Session = Awaited<ReturnType<typeof userSession>>['session'];

describe('Finance: prices, monthly closing and the executor panel (e2e)', () => {
  let ctx: TestContext;
  let project: Awaited<ReturnType<typeof createProject>>;
  let a: Session;
  let b: Session;
  let partnerA: string;
  let partnerB: string;
  let month: string;

  const activity = async (siteCode: string, step: number): Promise<string> =>
    (
      await ctx.ds.query(
        `SELECT a.id FROM activities a JOIN sites s ON s.id = a.site_id
          WHERE s.site_code = $1 AND a.project_deliverable_id = $2`,
        [siteCode, project.pipeline[step].id],
      )
    )[0].id;
  const clientApprove = (id: string) =>
    ctx.ds.query(
      `UPDATE activities SET state = 'CLIENT_APPROVED', client_approved_at = now() - interval '1 hour' WHERE id = $1`,
      [id],
    );
  const setPrices = (first: number, second: number) =>
    http(ctx.app, ctx.admin)
      .put(`/projects/${project.id}/pipeline`)
      .send({
        items: project.pipeline.map((p, i) => ({
          deliverableTypeId: p.deliverableTypeId,
          slaBusinessDays: 5,
          priceCents: i === 0 ? first : second,
        })),
      });

  beforeAll(async () => {
    ctx = await setupApp();
    const admin = http(ctx.app, ctx.admin);
    project = await createProject(ctx);
    const rows = [1, 2, 3].map((i) => ({
      line: i + 1,
      clientCode: `FIN-${i}`,
      siteCode: `FN00${i}`,
      uf: 'SP',
    }));
    await admin.post('/sites/import/commit').send({ projectId: project.id, rows });
    const site = async (code: string) =>
      (await admin.get(`/sites?projectId=${project.id}&search=${code}`)).body.items[0].id as string;
    const pa = await createPartner(ctx);
    const pb = await createPartner(ctx);
    partnerA = pa.id;
    partnerB = pb.id;
    a = (await userSession(ctx, UserRole.PARTNER, pa.id)).session;
    b = (await userSession(ctx, UserRole.PARTNER, pb.id)).session;
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: [await site('FIN-1'), await site('FIN-2')],
      action: 'ASSIGN_PARTNER',
      partnerId: pa.id,
    });
    await admin.post('/sites/bulk').send({
      projectId: project.id,
      siteIds: [await site('FIN-3')],
      action: 'ASSIGN_PARTNER',
      partnerId: pb.id,
    });
    month = (
      await ctx.ds.query(`SELECT to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS m`)
    )[0].m;
  });

  afterAll(async () => {
    await teardown(ctx);
  });

  it('prices are set per pipeline document and only the admin sees them', async () => {
    const res = await setPrices(30000, 0);
    expect(res.status).toBe(200);
    expect(res.body.pipeline.map((p: any) => p.priceCents)).toEqual([30000, 0]);
    expect((await setPrices(-1, 0)).status).toBe(400);
    expect((await http(ctx.app, a).get('/finance/summary')).status).toBe(403);
    expect((await http(ctx.app, a).get(`/finance/closings/preview?month=${month}`)).status).toBe(
      403,
    );
  });

  it('client approval turns forecast into "a receber"', async () => {
    await clientApprove(await activity('FN001', 0)); // A, priced
    await clientApprove(await activity('FN002', 1)); // A, no price yet
    await clientApprove(await activity('FN003', 0)); // B, priced
    const mine = await http(ctx.app, a).get('/finance/me');
    expect(mine.status).toBe(200);
    expect(mine.body.money).toMatchObject({
      receivableCents: 30000,
      receivableCount: 2,
      receivedCents: 0,
      // FN001 step 2 (no price) and FN002 step 1 (priced) are still ahead.
      forecastCents: 30000,
      forecastCount: 2,
      forecastUnpriced: 1,
    });
    expect(mine.body.work.clientApproved).toBe(2);
    expect(mine.body.receivable.every((r: any) => r.siteCode.startsWith('FN00'))).toBe(true);
    expect(mine.body.receivable.some((r: any) => r.siteCode === 'FN003')).toBe(false);
  });

  it('the monthly closing pays each executor once, with prices frozen', async () => {
    const admin = http(ctx.app, ctx.admin);
    const preview = await admin.get(`/finance/closings/preview?month=${month}`);
    expect(preview.body).toMatchObject({ alreadyClosed: 0, missingPrice: 1, totalCents: 60000 });
    expect(preview.body.partners.map((p: any) => p.id).sort()).toEqual([partnerA, partnerB].sort());

    const [y, m] = month.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    expect(
      (await admin.post('/finance/closings').send({ month: next, paidOn: `${month}-05` })).body
        .errorCode,
    ).toBe('FINANCE_MONTH_OPEN');

    const closed = await admin
      .post('/finance/closings')
      .send({ month, paidOn: `${month}-05`, notes: 'PIX' });
    expect(closed.status).toBe(201);
    expect(closed.body).toMatchObject({ payouts: 2, totalCents: 60000 });
    const again = await admin.post('/finance/closings').send({ month, paidOn: `${month}-05` });
    expect(again.status).toBe(409);
    expect(again.body.errorCode).toBe('FINANCE_MONTH_CLOSED');

    // A later price change does not touch what was paid.
    await setPrices(50000, 0);
    const mine = await http(ctx.app, a).get('/finance/me');
    expect(mine.body.money).toMatchObject({
      receivedCents: 30000,
      receivableCents: 0,
      receivableCount: 1,
    });
    expect(mine.body.payouts).toHaveLength(1);
    const detail = await http(ctx.app, a).get(`/finance/payouts/${mine.body.payouts[0].id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.items).toEqual([
      expect.objectContaining({ siteCode: 'FN001', amountCents: 30000 }),
    ]);

    const bell = await http(ctx.app, a).get('/notifications');
    expect(bell.body.items.some((n: any) => n.kind === 'PAYOUT' && /R\$ 300,00/.test(n.body))).toBe(
      true,
    );

    const csv = await admin.get(`/finance/export?month=${month}`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toMatch(/FN001;.*;"300,00";05\//);
  });

  it('an executor never reaches another executor closing; cancelling frees the documents', async () => {
    const admin = http(ctx.app, ctx.admin);
    const list = await admin.get(`/finance/payouts?month=${month}`);
    const ofB = list.body.items.find((p: any) => p.partner.id === partnerB);
    expect((await http(ctx.app, a).get(`/finance/payouts/${ofB.id}`)).status).toBe(404);

    expect((await admin.post(`/finance/payouts/${ofB.id}/cancel`).send({})).status).toBe(400);
    const cancelled = await admin
      .post(`/finance/payouts/${ofB.id}/cancel`)
      .send({ reason: 'Valor errado' });
    expect(cancelled.status).toBe(204);
    const mineB = await http(ctx.app, b).get('/finance/me');
    // Back to "a receber", now at the current price.
    expect(mineB.body.money).toMatchObject({ receivedCents: 0, receivableCents: 50000 });
    const summary = await admin.get('/finance/summary');
    const rowB = summary.body.partners.find((p: any) => p.id === partnerB);
    expect(rowB).toMatchObject({ receivableCents: 50000, paidCents: 0 });
    // The month is closed again for B only; A keeps its closing.
    const redo = await admin.post('/finance/closings').send({ month, paidOn: `${month}-06` });
    expect(redo.body).toMatchObject({ payouts: 1, totalCents: 50000 });
    expect(
      (await admin.post('/finance/closings').send({ month, paidOn: `${month}-06` })).status,
    ).toBe(409);
    expect((await http(ctx.app, a).get('/finance/me')).body.money.receivedCents).toBe(30000);
  });
});
