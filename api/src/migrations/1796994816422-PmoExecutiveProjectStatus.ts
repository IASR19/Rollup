import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The executive project goes from yes/no to three states. Generated, then changed to convert the
 * marks in place instead of dropping them: marked = HAVE; unmarked by someone (it has a date) =
 * MISSING, they looked and it was not there; never touched = TO_CHECK.
 */
export class PmoExecutiveProjectStatus1796994816422 implements MigrationInterface {
  name = 'PmoExecutiveProjectStatus1796994816422';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ALTER COLUMN "executive_project" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ALTER COLUMN "executive_project" TYPE character varying(10)
         USING CASE WHEN "executive_project" THEN 'HAVE'
                    WHEN "executive_project_at" IS NOT NULL THEN 'MISSING'
                    ELSE 'TO_CHECK' END`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ALTER COLUMN "executive_project" SET DEFAULT 'TO_CHECK'`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD CONSTRAINT "CHK_pmo_sites_executive_project" CHECK (executive_project IN ('TO_CHECK', 'MISSING', 'HAVE'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" DROP CONSTRAINT "CHK_pmo_sites_executive_project"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ALTER COLUMN "executive_project" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ALTER COLUMN "executive_project" TYPE boolean
         USING "executive_project" = 'HAVE'`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ALTER COLUMN "executive_project" SET DEFAULT false`,
    );
  }
}
