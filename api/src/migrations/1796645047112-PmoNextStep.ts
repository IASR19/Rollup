import { MigrationInterface, QueryRunner } from 'typeorm';

export class PmoNextStep1796645047112 implements MigrationInterface {
  name = 'PmoNextStep1796645047112';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "next_step" character varying(20)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "next_step"`);
  }
}
