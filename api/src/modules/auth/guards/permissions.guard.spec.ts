import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { Permission, ROLE_PERMISSIONS, roleHas } from '../../../common/auth/permissions';
import { ClsUser, UserRole } from '../../../common/types/cls-user';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PermissionsGuard } from './permissions.guard';

function context(
  user: Partial<ClsUser> | undefined,
  meta: Record<string, unknown>,
): ExecutionContext {
  const handler = () => undefined;
  for (const [k, v] of Object.entries(meta)) Reflect.defineMetadata(k, v, handler);
  return {
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

const guard = new PermissionsGuard(new Reflector());
const as = (role: UserRole) => ({ id: 'u', role, partnerId: null });

describe('PermissionsGuard', () => {
  it('routes without metadata are ADMIN-only', () => {
    expect(guard.canActivate(context(as(UserRole.ADMIN), {}))).toBe(true);
    expect(() => guard.canActivate(context(as(UserRole.PARTNER), {}))).toThrow();
    expect(() => guard.canActivate(context(as(UserRole.PMO), {}))).toThrow();
  });

  it('public routes pass without a user', () => {
    expect(guard.canActivate(context(undefined, { [IS_PUBLIC_KEY]: true }))).toBe(true);
  });

  it('lets in a role holding any of the listed permissions', () => {
    const meta = { [PERMISSIONS_KEY]: [Permission.ASSIGNED_WORK, Permission.OVERSIGHT_READ] };
    expect(guard.canActivate(context(as(UserRole.PARTNER), meta))).toBe(true);
    expect(guard.canActivate(context(as(UserRole.PMO), meta))).toBe(true);
    expect(guard.canActivate(context(as(UserRole.ADMIN), meta))).toBe(true);
    const work = { [PERMISSIONS_KEY]: [Permission.ASSIGNED_WORK] };
    expect(() => guard.canActivate(context(as(UserRole.PMO), work))).toThrow();
  });

  it('an empty / null permission list falls back to ADMIN-only', () => {
    expect(() =>
      guard.canActivate(context(as(UserRole.PARTNER), { [PERMISSIONS_KEY]: null })),
    ).toThrow();
    expect(() =>
      guard.canActivate(context(as(UserRole.PARTNER), { [PERMISSIONS_KEY]: [] })),
    ).toThrow();
  });
});

describe('role → permission map', () => {
  it('ADMIN holds every permission', () => {
    for (const p of Object.values(Permission)) expect(roleHas(UserRole.ADMIN, p)).toBe(true);
  });

  it('PMO reads what the admin reads and never works on activities or reviews', () => {
    expect([...ROLE_PERMISSIONS[UserRole.PMO]].sort()).toEqual(
      [
        Permission.SESSION,
        Permission.DASHBOARDS_READ,
        Permission.REPORTS_READ,
        Permission.OVERSIGHT_READ,
      ].sort(),
    );
  });

  it('PARTNER never decides reviews nor reads dashboards/reports', () => {
    for (const p of [
      Permission.REVIEW_DECIDE,
      Permission.DASHBOARDS_READ,
      Permission.REPORTS_READ,
      Permission.OVERSIGHT_READ,
    ])
      expect(roleHas(UserRole.PARTNER, p)).toBe(false);
  });
});
