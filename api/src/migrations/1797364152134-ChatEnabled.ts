import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChatEnabled1797364152134 implements MigrationInterface {
  name = 'ChatEnabled1797364152134';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "app_settings" ADD "ai_chat_enabled" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "app_settings" DROP COLUMN "ai_chat_enabled"`);
  }
}
