import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { BoardController } from './board.controller';
import { BoardService } from './board.service';
import { BoardColumn, ProjectBoard } from './entities/board.entities';

/** The Quadro of each project: created columns, who uses them and the order (decision I126). */
@Module({
  imports: [TypeOrmModule.forFeature([BoardColumn, ProjectBoard])],
  controllers: [BoardController],
  providers: [BoardService],
  exports: [BoardService],
})
export class BoardModule {}
