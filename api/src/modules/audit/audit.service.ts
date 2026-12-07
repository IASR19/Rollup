import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource, EntityManager } from 'typeorm';

import { AppClsStore } from '../../common/types/cls-user';
import { AuditLog } from './entities/audit-log.entity';

@Injectable()
export class AuditService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly cls: ClsService<AppClsStore>,
  ) {}

  async record(
    action: string,
    entityType: string,
    entityId: string | null,
    data?: Record<string, unknown>,
    manager?: EntityManager,
    actorId?: string,
  ) {
    const repo = (manager ?? this.dataSource.manager).getRepository(AuditLog);
    const createdBy =
      actorId ?? (this.cls.isActive() ? this.cls.get('user')?.id : undefined) ?? null;
    await repo.insert({ action, entityType, entityId, data: (data ?? null) as any, createdBy });
  }
}
