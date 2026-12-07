import { Global, Module } from '@nestjs/common';

import { BaseEntitySubscriber } from './subscribers/base-entity.subscriber';

@Global()
@Module({
  providers: [BaseEntitySubscriber],
})
export class CommonModule {}
