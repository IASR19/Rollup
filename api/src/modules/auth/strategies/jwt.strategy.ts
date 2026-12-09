import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Repository } from 'typeorm';

import { ClsUser } from '../../../common/types/cls-user';
import { jwtSettings } from '../../../config/jwt.config';
import { User } from '../../users/entities/user.entity';
import { AccessTokenPayload } from '../auth.constants';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: jwtSettings(config).accessSecret,
      algorithms: ['HS256'],
    });
  }

  /**
   * Role, company and active flag always come from the database, never from the token: deactivating a
   * user or changing their role takes effect on the very next request.
   */
  async validate(payload: AccessTokenPayload): Promise<ClsUser> {
    if (payload.typ !== 'access') throw new UnauthorizedException();
    const user = await this.users.findOne({
      where: { id: payload.sub },
      relations: { partner: true },
    });
    if (!user || !user.active || user.tokenVersion !== payload.tv)
      throw new UnauthorizedException();
    // A deactivated partner company locks out all of its people.
    if (user.partner && !user.partner.active) throw new UnauthorizedException();
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      partnerId: user.partnerId,
      superAdmin: user.superAdmin,
      mustChangePassword: user.mustChangePassword,
    };
  }
}
