import { MigrationInterface, QueryRunner } from 'typeorm';

export class EmailTemplateKinds1797176325498 implements MigrationInterface {
  name = 'EmailTemplateKinds1797176325498';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_project_email_templates_project"`);
    await queryRunner.query(
      `ALTER TABLE "project_email_templates" ADD "kind" character varying(20) NOT NULL DEFAULT 'DEMAND'`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_email_templates" ADD "to" text array NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_project_email_templates_project_kind" ON "project_email_templates" ("project_id", "kind") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_project_email_templates_project_kind"`);
    // Before this migration a project had one template (the demand): the report ones go, or the
    // one-per-project index below would fail on projects that have both.
    await queryRunner.query(`DELETE FROM "project_email_templates" WHERE "kind" <> 'DEMAND'`);
    await queryRunner.query(`ALTER TABLE "project_email_templates" DROP COLUMN "to"`);
    await queryRunner.query(`ALTER TABLE "project_email_templates" DROP COLUMN "kind"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_project_email_templates_project" ON "project_email_templates" ("project_id") `,
    );
  }
}
