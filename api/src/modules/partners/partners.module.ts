import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { User } from '../users/entities/user.entity';
import { UsersModule } from '../users/users.module';
import { Company } from './entities/company.entity';
import { Partner } from './entities/partner.entity';
import { CompaniesController, PartnersController } from './partners.controller';
import { PartnersService } from './partners.service';

@Module({
  imports: [TypeOrmModule.forFeature([Partner, Company, User]), UsersModule],
  controllers: [PartnersController, CompaniesController],
  providers: [PartnersService],
  exports: [PartnersService],
})
export class PartnersModule {}
