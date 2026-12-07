import { MigrationInterface, QueryRunner } from 'typeorm';

export class UserTutorialSeen1796679357661 implements MigrationInterface {
  name = 'UserTutorialSeen1796679357661';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "tutorial_seen_at" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "tutorial_seen_at"`);
  }
}
