import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ActivitiesModule } from '../activities/activities.module';
import { AccessLinksService } from './access-links.service';
import { User } from './entities/user.entity';
import { UserToken } from './entities/user-token.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, UserToken]), ActivitiesModule],
  controllers: [UsersController],
  providers: [UsersService, AccessLinksService],
  exports: [UsersService, AccessLinksService],
})
export class UsersModule {}
