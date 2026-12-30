import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { randomUUID } from 'crypto';

import { Permission, roleHas } from '../src/common/auth/permissions';
import { UserRole } from '../src/common/types/cls-user';
import { PERMISSIONS_KEY } from '../src/modules/auth/decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../src/modules/auth/decorators/public.decorator';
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

/**
 * Partner / PMO isolation. Two layers:
 *  1. Route inventory: every route reachable by a non-admin role must be listed here on purpose.
 *     A new route is ADMIN-only by default; opening it to PARTNER/PMO without updating this list
 *     fails the build, forcing a conscious review of what that role can see.
 *  2. Behaviour: partners never see other partners, admin data or anything that is not theirs.
 *     Object-level checks (sites, activities, files of another partner → 404) are added here as
 *     each of those resources is built (phases 1–3).
 */
const PUBLIC_ROUTES = [
  'GET /api/auth/access/:token',
  'GET /api/auth/signup/:token',
  'GET /api/cron/daily',
  // Acts once in the life of the database (first weekly report); answers with counts only.
  'GET /api/cron/first-weekly-report',
  'GET /api/cron/reports',
  'GET /api/health',
  'POST /api/auth/access/accept',
  'POST /api/auth/login',
  'POST /api/auth/logout',
  'POST /api/auth/refresh',
  'POST /api/auth/signup',
  // Dev/test stand-in for the bucket; authorized by the HMAC token of the URL (404 with s3).
  'GET /api/storage/local/object',
  'PUT /api/storage/local/part',
].sort();

const PARTNER_ROUTES = [
  'GET /api/auth/me',
  // Own password only: the temporary one, or confirmed by an e-mailed code.
  'POST /api/auth/password',
  'POST /api/auth/password/code',
  'POST /api/auth/password/confirm',
  // Marks the user's own guided tour as seen.
  'POST /api/auth/tutorial',
  'GET /api/partners/me',
  // Own company's work only (scoped in ActivitiesService / FilesService).
  'GET /api/activities/mine',
  'GET /api/activities/mine/summary',
  'GET /api/activities/:id',
  'GET /api/activities/:id/comments',
  'POST /api/activities/:id/comments',
  'POST /api/activities/:id/transitions',
  'PUT /api/activities/:id/forecast',
  // Stops their own task (solving is ADMIN-only); created columns of the board that name them.
  'POST /api/activities/:id/pendency',
  'PUT /api/activities/:id/column',
  // AI pre-review of their own task (scoped in AiReviewsService: another company's task is 404).
  'GET /api/activities/:id/ai-review',
  'POST /api/activities/:id/ai-review',
  'POST /api/files/uploads',
  'POST /api/files/:id/parts',
  'GET /api/files/:id/parts',
  'POST /api/files/:id/complete',
  'DELETE /api/files/:id/upload',
  'GET /api/files/:id/download',
  // Own task's submissions of the current revision, while in progress (FilesService.remove).
  'DELETE /api/files/:id',
  // Issues on their own activities; their own bell.
  'GET /api/issues',
  'POST /api/issues',
  'POST /api/issues/:id/resolve',
  'GET /api/notifications',
  'POST /api/notifications/read',
  // Own money panel and own closings only (scoped in FinanceService).
  'GET /api/finance/me',
  'GET /api/finance/payouts/:id',
  // Rollup Bot: only the caller's own conversations, about projects they work on (ChatService).
  'GET /api/chat/projects',
  'PUT /api/chat/project',
  // Session list: only the caller's own conversations of the project (user_id in the query).
  'GET /api/chat/projects/:projectId/conversations',
  'GET /api/chat/projects/:projectId/messages',
  'POST /api/chat/projects/:projectId/messages',
  'POST /api/chat/projects/:projectId/read',
  'POST /api/chat/messages/:id/retry',
  'GET /api/chat/unread',
  // Docs auxiliares: download only, of projects they have a task in or were linked to (AuxDocsService).
  'GET /api/aux-docs/projects',
  'GET /api/aux-docs/projects/:projectId',
  'GET /api/aux-docs/projects/:projectId/tree',
].sort();
const PMO_ROUTES = [
  // The one write besides their own account: a board column says by itself who uses it, and the
  // superadmin may name the PMO (decision I126). Nobody is named by default.
  'PUT /api/activities/:id/column',
  'GET /api/projects/:projectId/board',
  'GET /api/auth/me',
  'POST /api/auth/password',
  'POST /api/auth/password/code',
  'POST /api/auth/password/confirm',
  'POST /api/auth/tutorial',
  'GET /api/lookups',
  'GET /api/notifications',
  'POST /api/notifications/read',
  // The PMO sheet's Painel as in Excel: aggregates only (esteira and slicer items), read-only.
  'GET /api/pmo/panel',
  // Reads everything the admin reads (OVERSIGHT_READ): GET only, never money (no /finance,
  // no prices in the pipeline) nor the signup links (their codes are secret).
  'GET /api/activities',
  'GET /api/activities/:id',
  'GET /api/activities/:id/comments',
  // Status only, never the findings.
  'GET /api/activities/:id/ai-review',
  'GET /api/aux-docs/projects',
  'GET /api/aux-docs/projects/:projectId',
  'GET /api/aux-docs/projects/:projectId/tree',
  'GET /api/catalog/deliverable-types',
  'GET /api/catalog/holidays',
  'GET /api/catalog/scopes',
  'GET /api/catalog/settings',
  'GET /api/companies',
  'GET /api/files/:id/download',
  'GET /api/issues',
  'GET /api/partners',
  'GET /api/partners/:id',
  'GET /api/pmo/by-site/:siteId',
  'GET /api/pmo/imports',
  'GET /api/pmo/overview',
  'GET /api/pmo/sites',
  'GET /api/pmo/sites/ids',
  'GET /api/pmo/sites/:id/work-notes',
  'GET /api/pmo/summary',
  'GET /api/projects',
  'GET /api/projects/overview',
  'GET /api/projects/:id',
  'GET /api/projects/:id/meeting-report',
  'GET /api/projects/:id/premises',
  'GET /api/projects/:projectId/executors',
  'GET /api/sites',
  'GET /api/sites/:id',
  'GET /api/sites/ids',
  'GET /api/users',
  'GET /api/users/:id',
].sort();

interface RouteInfo {
  route: string;
  isPublic: boolean;
  permissions: Permission[] | null;
}

function inventory(ctx: TestContext): RouteInfo[] {
  const routes: RouteInfo[] = [];
  const join = (...parts: string[]) =>
    '/' +
    parts
      .map((p) => p.replace(/^\/+|\/+$/g, ''))
      .filter(Boolean)
      .join('/');
  for (const module of ctx.app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as any;
      if (!controller?.prototype) continue;
      const base: string = Reflect.getMetadata(PATH_METADATA, controller) ?? '';
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = controller.prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler);
        const method = Reflect.getMetadata(METHOD_METADATA, handler);
        if (path === undefined || method === undefined) continue;
        const pick = <T>(key: string): T | undefined =>
          Reflect.getMetadata(key, handler) !== undefined
            ? Reflect.getMetadata(key, handler)
            : Reflect.getMetadata(key, controller);
        routes.push({
          route: `${RequestMethod[method]} ${join('api', base, path)}`,
          isPublic: Boolean(pick<boolean>(IS_PUBLIC_KEY)),
          permissions: pick<Permission[] | null>(PERMISSIONS_KEY) ?? null,
        });
      }
    }
  }
  return routes;
}

function reachableBy(routes: RouteInfo[], role: UserRole) {
  return routes
    .filter(
      (r) =>
        !r.isPublic &&
        r.permissions &&
        r.permissions.length > 0 &&
        // Same rule as the PermissionsGuard: any of the listed permissions.
        r.permissions.some((p) => roleHas(role, p)),
    )
    .map((r) => r.route)
    .sort();
}

describe('Partner and PMO isolation', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(() => teardown(ctx));

  describe('route inventory (secure by default)', () => {
    it('only the reviewed routes are public', () => {
      const routes = inventory(ctx);
      expect(routes.length).toBeGreaterThan(10);
      expect(
        routes
          .filter((r) => r.isPublic)
          .map((r) => r.route)
          .sort(),
      ).toEqual(PUBLIC_ROUTES);
    });

    it('only the reviewed routes are reachable by PARTNER', () => {
      expect(reachableBy(inventory(ctx), UserRole.PARTNER)).toEqual(PARTNER_ROUTES);
    });

    it('only the reviewed routes are reachable by PMO', () => {
      expect(reachableBy(inventory(ctx), UserRole.PMO)).toEqual(PMO_ROUTES);
    });
  });

  describe('PMO reads like the admin, changes nothing and never sees money', () => {
    let pmo: Awaited<ReturnType<typeof userSession>>;
    let projectId: string;
    let siteId: string;
    let activityId: string;
    let fileId: string;

    beforeAll(async () => {
      pmo = await userSession(ctx, UserRole.PMO);
      const admin = http(ctx.app, ctx.admin);
      const project = await createProject(ctx);
      projectId = project.id;
      await admin
        .put(`/projects/${projectId}/pipeline`)
        .send({
          items: project.pipeline.map((p) => ({
            deliverableTypeId: p.deliverableTypeId,
            slaBusinessDays: 5,
            priceCents: 123_45,
          })),
        })
        .expect(200);
      await admin
        .post('/sites/import/commit')
        .send({ projectId, rows: [{ line: 2, clientCode: 'PMO-1', siteCode: 'PMO001', uf: 'SP' }] })
        .expect(200);
      [siteId] = (await admin.get(`/sites/ids?projectId=${projectId}`)).body.ids as string[];
      const partner = await createPartner(ctx, 'Empresa PMO');
      await admin.post('/sites/bulk').send({
        projectId,
        siteIds: [siteId],
        action: 'ASSIGN_PARTNER',
        partnerId: partner.id,
        projectDeliverableId: project.pipeline[0].id,
      });
      const site = await admin.get(`/sites/${siteId}`).expect(200);
      activityId = (site.body.activities as { id: string }[])[0].id;
      const up = await uploadSmall(
        ctx,
        ctx.admin,
        { purpose: 'INPUT_PACKAGE', siteId },
        'pacote.pdf',
        Buffer.from('pdf'),
      );
      expect(up.status).toBe(200);
      fileId = up.body.id as string;
    });

    it('reads projects, sites, the board, a task, executors, catalog and users, and downloads files', async () => {
      const as = http(ctx.app, pmo.session);
      for (const url of [
        '/projects',
        `/projects/${projectId}`,
        `/projects/${projectId}/meeting-report`,
        `/sites?projectId=${projectId}`,
        `/sites/${siteId}`,
        `/activities?projectId=${projectId}`,
        `/activities/${activityId}`,
        `/issues?activityId=${activityId}`,
        '/partners',
        '/companies',
        '/catalog/deliverable-types',
        '/catalog/scopes',
        '/catalog/holidays',
        '/catalog/settings',
        '/users',
        '/pmo/imports',
        '/pmo/overview',
        '/projects/overview',
      ]) {
        const res = await as.get(url);
        expect([url, res.status]).toEqual([url, 200]);
      }
      const task = await as.get(`/activities/${activityId}`).expect(200);
      // Nothing to do on the task: the pipeline rules give the PMO no action.
      expect(task.body.actions).toEqual([]);
      const board = await as.get(`/activities?projectId=${projectId}`).expect(200);
      for (const card of board.body.items as { actions: unknown[] }[])
        expect(card.actions).toEqual([]);
      await as.get(`/files/${fileId}/download`).expect(200);
    });

    it('never receives a price; the admin still does', async () => {
      const as = http(ctx.app, pmo.session);
      for (const url of [
        `/projects/${projectId}`,
        `/sites/${siteId}`,
        `/sites?projectId=${projectId}`,
      ]) {
        const res = await as.get(url).expect(200);
        expect([url, allKeys(res.body).has('priceCents')]).toEqual([url, false]);
      }
      const admin = await http(ctx.app, ctx.admin).get(`/projects/${projectId}`).expect(200);
      expect(admin.body.pipeline[0].priceCents).toBe(123_45);
    });

    it('gets 403 on money, on the signup links and on every write route', async () => {
      const as = http(ctx.app, pmo.session);
      for (const url of [
        '/finance/summary',
        '/finance/payouts',
        '/finance/export',
        '/signup-links',
        '/ai-admin/overview',
        '/ai-admin/effectiveness',
        '/ai-admin/rankings?kind=topics',
        '/ai-admin/settings',
        '/ai-admin/topups',
        '/ai-admin/topics',
      ])
        expect([url, (await as.get(url)).status]).toEqual([url, 403]);
      const writes = inventory(ctx).filter(
        (r) => !r.isPublic && !r.route.startsWith('GET ') && !PMO_ROUTES.includes(r.route),
      );
      expect(writes.length).toBeGreaterThan(30);
      for (const { route } of writes) {
        const [method, path] = route.split(' ');
        const url = path.replace(/^\/api/, '').replace(/:\w+/g, randomUUID());
        const res = await (as as any)[method.toLowerCase()](url).send({});
        expect([route, res.status]).toEqual([route, 403]);
      }
    });
  });

  describe('behaviour', () => {
    let partnerA: { id: string; name: string };
    let partnerB: { id: string; name: string };
    let a: Awaited<ReturnType<typeof userSession>>;
    let pmo: Awaited<ReturnType<typeof userSession>>;

    beforeAll(async () => {
      partnerA = await createPartner(ctx, 'Empresa A');
      partnerB = await createPartner(ctx, 'Empresa B');
      a = await userSession(ctx, UserRole.PARTNER, partnerA.id);
      await userSession(ctx, UserRole.PARTNER, partnerB.id);
      pmo = await userSession(ctx, UserRole.PMO);
    });

    it('partner sees only its own company, with no administrative fields', async () => {
      const res = await http(ctx.app, a.session).get('/partners/me').expect(200);
      expect(res.body).toEqual({ id: partnerA.id, name: 'Empresa A', companyName: null });
      expect(JSON.stringify(res.body)).not.toContain('Empresa B');
    });

    it('partner cannot list partners, open another partner or manage users', async () => {
      for (const url of [
        '/partners',
        '/companies',
        `/partners/${partnerB.id}`,
        `/partners/${partnerA.id}`,
        '/users',
        `/users/${a.id}`,
      ]) {
        const res = await http(ctx.app, a.session).get(url);
        expect(res.status).toBe(403);
        expect(JSON.stringify(res.body)).not.toContain('Empresa B');
      }
      expect(
        (await http(ctx.app, a.session).post('/partners').send({ name: 'X', email: 'x@e2e.test' }))
          .status,
      ).toBe(403);
      expect(
        (await http(ctx.app, a.session).patch(`/partners/${partnerB.id}`).send({ name: 'X' }))
          .status,
      ).toBe(403);
    });

    it('partner session payload exposes only its own company', async () => {
      const me = await http(ctx.app, a.session).get('/auth/me').expect(200);
      expect(me.body.partner).toEqual({ id: partnerA.id, name: 'Empresa A' });
      expect([...allKeys(me.body)].sort()).toEqual(
        [
          'email',
          'id',
          'mustChangePassword',
          'name',
          'partner',
          'role',
          'superAdmin',
          'tutorialSeen',
        ].sort(),
      );
      expect(me.body.superAdmin).toBe(false);
    });

    it('PMO reads the executors but is not one and changes nothing', async () => {
      expect((await http(ctx.app, pmo.session).get('/partners/me')).status).toBe(403);
      await http(ctx.app, pmo.session).get('/partners').expect(200);
      await http(ctx.app, pmo.session).get(`/partners/${partnerA.id}`).expect(200);
      expect(
        (await http(ctx.app, pmo.session).patch(`/partners/${partnerA.id}`).send({ name: 'X' }))
          .status,
      ).toBe(403);
      const me = await http(ctx.app, pmo.session).get('/auth/me').expect(200);
      expect(me.body.partner).toBeNull();
    });
  });
});
