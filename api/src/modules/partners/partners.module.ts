import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { User } from '../users/entities/user.entity';
import { UsersModule } from '../users/users.module';
import { Company } from './entities/company.entity';
import { Partner } from './entities/partner.entity';
import { ProjectPartner } from './entities/project-partner.entity';
import { SignupLink } from './entities/signup-link.entity';
import {
  CompaniesController,
  PartnersController,
  ProjectExecutorsController,
  SignupLinksController,
} from './partners.controller';
import { PartnersService } from './partners.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Partner, Company, User, SignupLink, ProjectPartner]),
    UsersModule,
  ],
  controllers: [
    PartnersController,
    CompaniesController,
    SignupLinksController,
    ProjectExecutorsController,
  ],
  providers: [PartnersService],
  exports: [PartnersService],
})
export class PartnersModule {}
