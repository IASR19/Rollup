import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChatForPartners1798511357927 implements MigrationInterface {
  name = 'ChatForPartners1798511357927';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "app_settings" ADD "ai_chat_partners" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "app_settings" DROP COLUMN "ai_chat_partners"`);
  }
}
