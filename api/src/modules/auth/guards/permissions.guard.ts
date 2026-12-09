import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { Permission, roleHas } from '../../../common/auth/permissions';
import { CommonErrorCodes } from '../../../common/constants/error-codes';
import { AppException, UnauthorizedOperationException } from '../../../common/exceptions';
import { ClsUser, UserRole } from '../../../common/types/cls-user';
import { PERMISSIONS_KEY, SUPER_ADMIN_KEY } from '../decorators/permissions.decorator';
import { ALLOW_PENDING_PASSWORD_KEY, IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const user = context.switchToHttp().getRequest<{ user?: ClsUser }>().user;
    if (!user) throw new UnauthorizedOperationException();

    if (
      user.mustChangePassword &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD_KEY, targets)
    )
      throw new AppException(
        HttpStatus.FORBIDDEN,
        CommonErrorCodes.PASSWORD_CHANGE_REQUIRED,
        'Troque a sua senha para continuar.',
      );

    const required = this.reflector.getAllAndOverride<Permission[] | null>(
      PERMISSIONS_KEY,
      targets,
    );
    const allowed =
      required && required.length > 0
        ? required.some((p) => roleHas(user.role, p))
        : user.role === UserRole.ADMIN;
    if (!allowed) throw new UnauthorizedOperationException();
    if (
      this.reflector.getAllAndOverride<boolean>(SUPER_ADMIN_KEY, targets) &&
      !(user.role === UserRole.ADMIN && user.superAdmin)
    )
      throw new UnauthorizedOperationException();
    return true;
  }
}
