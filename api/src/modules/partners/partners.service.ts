import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CommonErrorCodes } from '../../common/constants/error-codes';
import { ConflictException, ResourceNotFoundException } from '../../common/exceptions';
import { isUniqueViolation } from '../../shared/helpers/transaction';
import { AuditService } from '../audit/audit.service';
import { User } from '../users/entities/user.entity';
import { CreatePartnerDto, UpdatePartnerDto } from './dto/partner.dto';
import { Partner } from './entities/partner.entity';

/** Admin view of a partner company. */
function adminView(p: Partner, userCount: number) {
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    document: p.document,
    contactEmail: p.contactEmail,
    contactPhone: p.contactPhone,
    notes: p.notes,
    active: p.active,
    userCount,
    createdAt: p.createdAt,
  };
}

@Injectable()
export class PartnersService {
  constructor(
    @InjectRepository(Partner) private readonly partners: Repository<Partner>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const partners = await this.partners.find({ order: { active: 'DESC', name: 'ASC' } });
    const counts: { partnerId: string; count: string }[] = await this.users
      .createQueryBuilder('u')
      .select('u.partnerId', 'partnerId')
      .addSelect('COUNT(*)', 'count')
      .where('u.partnerId IS NOT NULL')
      .groupBy('u.partnerId')
      .getRawMany();
    const byPartner = new Map(counts.map((c) => [c.partnerId, Number(c.count)]));
    return { items: partners.map((p) => adminView(p, byPartner.get(p.id) ?? 0)) };
  }

  async get(id: string) {
    const partner = await this.partners.findOneBy({ id });
    if (!partner) throw new ResourceNotFoundException('Parceiro');
    return adminView(partner, await this.users.countBy({ partnerId: id }));
  }

  /** What a partner user may see about their own company — nothing administrative. */
  async own(partnerId: string) {
    const partner = await this.partners.findOneBy({ id: partnerId });
    if (!partner) throw new ResourceNotFoundException('Parceiro');
    return { id: partner.id, name: partner.name, kind: partner.kind };
  }

  async create(dto: CreatePartnerDto) {
    try {
      const partner = await this.partners.save(
        this.partners.create({
          name: dto.name,
          kind: dto.kind,
          document: dto.document ?? null,
          contactEmail: dto.contactEmail ?? null,
          contactPhone: dto.contactPhone ?? null,
          notes: dto.notes ?? null,
          active: true,
        }),
      );
      await this.audit.record('partner.create', 'partner', partner.id, { name: partner.name });
      return adminView(partner, 0);
    } catch (error) {
      throw this.mapUnique(error);
    }
  }

  async update(id: string, dto: UpdatePartnerDto) {
    if (!(await this.partners.existsBy({ id }))) throw new ResourceNotFoundException('Parceiro');
    const patch: Partial<Partner> = {};
    for (const key of [
      'name',
      'kind',
      'document',
      'contactEmail',
      'contactPhone',
      'notes',
      'active',
    ] as const) {
      if (dto[key] !== undefined) (patch as any)[key] = dto[key];
    }
    try {
      if (Object.keys(patch).length > 0) await this.partners.update(id, patch);
    } catch (error) {
      throw this.mapUnique(error);
    }
    if (dto.active === false) {
      // Revoke every session of the company's people right away.
      await this.users.increment({ partnerId: id }, 'tokenVersion', 1);
    }
    await this.audit.record('partner.update', 'partner', id, { fields: Object.keys(patch) });
    return this.get(id);
  }

  private mapUnique(error: unknown) {
    if (isUniqueViolation(error))
      return new ConflictException(
        CommonErrorCodes.PARTNER_DOCUMENT_TAKEN,
        'Já existe um parceiro com este CPF/CNPJ.',
      );
    return error;
  }
}
