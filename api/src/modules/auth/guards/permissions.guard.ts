import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { Permission, roleHas } from '../../../common/auth/permissions';
import { UnauthorizedOperationException } from '../../../common/exceptions';
import { ClsUser, UserRole } from '../../../common/types/cls-user';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const user = context.switchToHttp().getRequest<{ user?: ClsUser }>().user;
    if (!user) throw new UnauthorizedOperationException();

    const required = this.reflector.getAllAndOverride<Permission[] | null>(
      PERMISSIONS_KEY,
      targets,
    );
    const allowed =
      required && required.length > 0
        ? required.every((p) => roleHas(user.role, p))
        : user.role === UserRole.ADMIN;
    if (!allowed) throw new UnauthorizedOperationException();
    return true;
  }
}
