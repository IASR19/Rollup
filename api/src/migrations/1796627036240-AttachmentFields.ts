import { MigrationInterface, QueryRunner } from 'typeorm';

export class AttachmentFields1796627036240 implements MigrationInterface {
  name = 'AttachmentFields1796627036240';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "attachment_fields" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "name" character varying(80) NOT NULL, "position" integer NOT NULL DEFAULT '0', "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_670cf2493d257cff31cc726f831" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_attachment_fields_name" ON "attachment_fields" ("project_id", "name") `,
    );
    await queryRunner.query(`ALTER TABLE "files" ADD "field_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "attachment_fields" ADD CONSTRAINT "FK_7b2d5e716152164ede92f257e7c" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_bd17a4ffd78fbeb3c98444b86b7" FOREIGN KEY ("field_id") REFERENCES "attachment_fields"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_bd17a4ffd78fbeb3c98444b86b7"`);
    await queryRunner.query(
      `ALTER TABLE "attachment_fields" DROP CONSTRAINT "FK_7b2d5e716152164ede92f257e7c"`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP COLUMN "field_id"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_attachment_fields_name"`);
    await queryRunner.query(`DROP TABLE "attachment_fields"`);
  }
}
