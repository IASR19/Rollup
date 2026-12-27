import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdminNotificationPrefs1798394940366 implements MigrationInterface {
  name = 'AdminNotificationPrefs1798394940366';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "notify_deliveries" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "notify_daily_report" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "notify_weekly_report" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "notify_weekly_report"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "notify_daily_report"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "notify_deliveries"`);
  }
}
