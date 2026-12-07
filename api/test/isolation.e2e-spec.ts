import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';

import { Permission, roleHas } from '../src/common/auth/permissions';
import { UserRole } from '../src/common/types/cls-user';
import { PERMISSIONS_KEY } from '../src/modules/auth/decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../src/modules/auth/decorators/public.decorator';
import {
  allKeys,
  createPartner,
  http,
  setupApp,
  teardown,
  TestContext,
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
  'GET /api/partners/me',
  // Own company's work only (scoped in ActivitiesService / FilesService).
  'GET /api/activities/mine',
  'GET /api/activities/mine/summary',
  'GET /api/activities/:id',
  'POST /api/activities/:id/transitions',
  'PUT /api/activities/:id/forecast',
  'POST /api/files/uploads',
  'POST /api/files/:id/parts',
  'GET /api/files/:id/parts',
  'POST /api/files/:id/complete',
  'DELETE /api/files/:id/upload',
  'GET /api/files/:id/download',
  // Issues on their own activities; their own bell.
  'GET /api/issues',
  'POST /api/issues',
  'POST /api/issues/:id/resolve',
  'GET /api/notifications',
  'POST /api/notifications/read',
  // Own money panel and own closings only (scoped in FinanceService).
  'GET /api/finance/me',
  'GET /api/finance/payouts/:id',
].sort();
const PMO_ROUTES = [
  'GET /api/auth/me',
  'POST /api/auth/password',
  'POST /api/auth/password/code',
  'POST /api/auth/password/confirm',
  'GET /api/lookups',
  'GET /api/notifications',
  'POST /api/notifications/read',
  // The PMO sheet's Painel as in Excel: aggregates only (esteira and slicer items), read-only.
  'GET /api/pmo/panel',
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
        r.permissions.every((p) => roleHas(role, p)),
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
        ['email', 'id', 'mustChangePassword', 'name', 'partner', 'role'].sort(),
      );
    });

    it('PMO sees no partner data at all', async () => {
      for (const url of ['/partners', '/partners/me', `/partners/${partnerA.id}`, '/users']) {
        expect((await http(ctx.app, pmo.session).get(url)).status).toBe(403);
      }
      const me = await http(ctx.app, pmo.session).get('/auth/me').expect(200);
      expect(me.body.partner).toBeNull();
    });
  });
});
