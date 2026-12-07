import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource, EntitySubscriberInterface, InsertEvent, UpdateEvent } from 'typeorm';

import { BaseEntity, ImmutableEntity } from '../entities/base.entity';
import { AppClsStore } from '../types/cls-user';

@Injectable()
export class BaseEntitySubscriber implements EntitySubscriberInterface {
  constructor(
    @InjectDataSource() dataSource: DataSource,
    private readonly cls: ClsService<AppClsStore>,
  ) {
    dataSource.subscribers.push(this);
  }

  private currentUserId(): string | null {
    return this.cls.isActive() ? (this.cls.get('user')?.id ?? null) : null;
  }

  beforeInsert(event: InsertEvent<any>) {
    const entity = event.entity;
    if (!(entity instanceof BaseEntity) && !(entity instanceof ImmutableEntity)) return;
    const userId = this.currentUserId();
    if (userId && !entity.createdBy) entity.createdBy = userId;
    if (entity instanceof BaseEntity && userId && !entity.updatedBy) entity.updatedBy = userId;
  }

  beforeUpdate(event: UpdateEvent<any>) {
    const entity = event.entity;
    if (!(entity instanceof BaseEntity)) return;
    const userId = this.currentUserId();
    if (userId) entity.updatedBy = userId;
  }
}
