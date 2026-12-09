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
import { CreateUserDto, SetPasswordDto, UpdateUserDto } from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@RequireAdmin()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions(Permission.OVERSIGHT_READ)
  list() {
    return this.users.list();
  }

  @Get(':id')
  @RequirePermissions(Permission.OVERSIGHT_READ)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Post()
  create(@Body() dto: CreateUserDto, @CurrentUser() actor: ClsUser) {
    return this.users.create(dto, actor);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: ClsUser,
  ) {
    return this.users.update(id, dto, actor);
  }

  /** Sets a new password for the user (admin). Signs the user out everywhere. */
  @Put(':id/password')
  setPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetPasswordDto,
    @CurrentUser() actor: ClsUser,
  ) {
    return this.users.setPassword(id, dto.password, actor);
  }

  /** Logical delete (admin, never themselves). */
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: ClsUser) {
    return this.users.remove(id, actor);
  }

  @Post(':id/access-link')
  @HttpCode(200)
  accessLink(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: ClsUser) {
    return this.users.issueAccessLink(id, actor);
  }
}
