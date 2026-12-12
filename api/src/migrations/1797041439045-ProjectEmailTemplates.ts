import { MigrationInterface, QueryRunner } from 'typeorm';

export class ProjectEmailTemplates1797041439045 implements MigrationInterface {
  name = 'ProjectEmailTemplates1797041439045';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "project_email_templates" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "subject" character varying(300) NOT NULL, "body" text NOT NULL, "cc" text array NOT NULL DEFAULT '{}', "columns" text array NOT NULL, CONSTRAINT "PK_4851d8d06a2997cef9d0066d2eb" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_project_email_templates_project" ON "project_email_templates" ("project_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "project_email_templates" ADD CONSTRAINT "FK_eba74b103d2d5225b02d6f8cfe2" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "project_email_templates" DROP CONSTRAINT "FK_eba74b103d2d5225b02d6f8cfe2"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_project_email_templates_project"`);
    await queryRunner.query(`DROP TABLE "project_email_templates"`);
  }
}
