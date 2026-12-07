import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { ClsUser } from '../../common/types/cls-user';
import { CurrentUser, RequireAdmin } from '../auth/decorators/permissions.decorator';
import { CreateUserDto, SetPasswordDto, UpdateUserDto } from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@RequireAdmin()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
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

  @Post(':id/access-link')
  @HttpCode(200)
  accessLink(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.issueAccessLink(id);
  }
}
