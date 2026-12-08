import { MigrationInterface, QueryRunner } from 'typeorm';

export class PmoExecutiveProject1796731208857 implements MigrationInterface {
  name = 'PmoExecutiveProject1796731208857';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD "executive_project" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD "executive_project_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "executive_project_by" uuid`);
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD CONSTRAINT "FK_5a719a27bfbf80ca135dd77171e" FOREIGN KEY ("executive_project_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" DROP CONSTRAINT "FK_5a719a27bfbf80ca135dd77171e"`,
    );
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "executive_project_by"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "executive_project_at"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "executive_project"`);
  }
}
