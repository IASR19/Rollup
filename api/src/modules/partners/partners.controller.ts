import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { Permission } from '../../common/auth/permissions';
import { ClsUser } from '../../common/types/cls-user';
import {
  CurrentUser,
  RequireAdmin,
  RequirePermissions,
} from '../auth/decorators/permissions.decorator';
import {
  CreateCompanyDto,
  CreatePartnerDto,
  CreateSignupLinkDto,
  LinkProjectExecutorsDto,
  SetPartnerProjectsDto,
  UpdateCompanyDto,
  UpdatePartnerDto,
} from './dto/partner.dto';
import { PartnersService } from './partners.service';

/** Executors (partner people). Admin only, except the executor's own profile. */
@ApiTags('partners')
@ApiBearerAuth()
@RequireAdmin()
@Controller('partners')
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  /** The executor's own profile. Declared before ':id' so "me" is not parsed as an id. */
  @RequirePermissions(Permission.OWN_PARTNER_READ)
  @Get('me')
  me(@CurrentUser() user: ClsUser) {
    // ADMIN also holds the permission but is not an executor.
    if (!user.partnerId) return null;
    return this.partners.own(user.partnerId);
  }

  @Get()
  @RequirePermissions(Permission.OVERSIGHT_READ)
  list() {
    return this.partners.list();
  }

  @Get(':id')
  @RequirePermissions(Permission.OVERSIGHT_READ)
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

  /** Projects the executor may open without having a task in them (admin). */
  @Put(':id/projects')
  setProjects(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetPartnerProjectsDto) {
    return this.partners.setProjects(id, dto);
  }
}

/** Executors with access to one project, managed from the project's settings. */
@ApiTags('partners')
@ApiBearerAuth()
@RequireAdmin()
@Controller('projects/:projectId/executors')
export class ProjectExecutorsController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  @RequirePermissions(Permission.OVERSIGHT_READ)
  list(@Param('projectId', ParseUUIDPipe) projectId: string) {
    return this.partners.projectExecutors(projectId);
  }

  @Post()
  @HttpCode(200)
  link(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: LinkProjectExecutorsDto,
    @CurrentUser() user: ClsUser,
  ) {
    return this.partners.linkExecutors(projectId, dto, user.id);
  }

  @Delete(':partnerId')
  @HttpCode(204)
  async unlink(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('partnerId', ParseUUIDPipe) partnerId: string,
  ) {
    await this.partners.unlinkExecutor(projectId, partnerId);
  }
}

/** Optional company registry executors may be linked to. Admin only. */
@ApiTags('companies')
@ApiBearerAuth()
@RequireAdmin()
@Controller('companies')
export class CompaniesController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  @RequirePermissions(Permission.OVERSIGHT_READ)
  list() {
    return this.partners.listCompanies();
  }

  @Post()
  create(@Body() dto: CreateCompanyDto) {
    return this.partners.createCompany(dto);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCompanyDto) {
    return this.partners.updateCompany(id, dto);
  }
}

/** Shared sign-up links for executors. Admin only (the sign-up itself is public, under /auth). */
@ApiTags('partners')
@ApiBearerAuth()
@RequireAdmin()
@Controller('signup-links')
export class SignupLinksController {
  constructor(private readonly partners: PartnersService) {}

  @Get()
  list() {
    return this.partners.listSignupLinks();
  }

  @Post()
  create(@Body() dto: CreateSignupLinkDto) {
    return this.partners.createSignupLink(dto);
  }

  @Post(':id/revoke')
  @HttpCode(200)
  revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.partners.revokeSignupLink(id);
  }
}
