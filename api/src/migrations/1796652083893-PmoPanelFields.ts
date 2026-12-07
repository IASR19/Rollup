import { MigrationInterface, QueryRunner } from 'typeorm';

export class PmoPanelFields1796652083893 implements MigrationInterface {
  name = 'PmoPanelFields1796652083893';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "in_panel" boolean`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "project_year" character varying(10)`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "ovbk" character varying(40)`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "survey_vendor" character varying(120)`);
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD "installer_vendor" character varying(120)`,
    );
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "rollout_status" character varying(60)`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "wr_sent" boolean`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "wr_approved" boolean`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "ppi_done" boolean`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "ppi_done"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "wr_approved"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "wr_sent"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "rollout_status"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "installer_vendor"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "survey_vendor"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "ovbk"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "project_year"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "in_panel"`);
  }
}
