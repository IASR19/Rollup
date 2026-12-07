import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequirePermissions,
} from '../auth/decorators/permissions.decorator';
import { CreatePartnerDto, UpdatePartnerDto } from './dto/partner.dto';
import { PartnersService } from './partners.service';

@ApiTags('partners')
@ApiBearerAuth()
@RequireAdmin()
@Controller('partners')
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  /** The partner user's own company. Declared before ':id' so "me" is not parsed as an id. */
  @RequirePermissions(Permission.OWN_PARTNER_READ)
  @Get('me')
  me(@CurrentUser() user: ClsUser) {
    // ADMIN also holds the permission but has no company.
    if (!user.partnerId) return null;
    return this.partners.own(user.partnerId);
  }

  @Get()
  list() {
    return this.partners.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.partners.get(id);
  }

  @Post()
  create(@Body() dto: CreatePartnerDto) {
    return this.partners.create(dto);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePartnerDto) {
    return this.partners.update(id, dto);
  }
}
