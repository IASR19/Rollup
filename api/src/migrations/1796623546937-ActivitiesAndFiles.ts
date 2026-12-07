import { MigrationInterface, QueryRunner } from 'typeorm';

export class ActivitiesAndFiles1796623546937 implements MigrationInterface {
  name = 'ActivitiesAndFiles1796623546937';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind" AS ENUM('INPUT_PACKAGE', 'SUBMISSION', 'REVIEW_ATTACHMENT')`,
    );
    await queryRunner.query(`CREATE TYPE "public"."file_status" AS ENUM('UPLOADING', 'READY')`);
    await queryRunner.query(
      `CREATE TABLE "files" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "kind" "public"."file_kind" NOT NULL, "status" "public"."file_status" NOT NULL DEFAULT 'UPLOADING', "site_id" uuid NOT NULL, "activity_id" uuid, "revision" integer, "review_id" uuid, "partner_id" uuid, "original_name" character varying(255) NOT NULL, "display_name" character varying(255) NOT NULL, "extension" character varying(12) NOT NULL, "content_type" character varying(120) NOT NULL, "size_bytes" bigint NOT NULL, "storage_key" character varying(400) NOT NULL, "upload_id" character varying(400), "part_size" integer, "note" text, "uploaded_at" TIMESTAMP WITH TIME ZONE, "deleted_by" uuid, CONSTRAINT "CHK_files_submission" CHECK (kind <> 'SUBMISSION' OR (activity_id IS NOT NULL AND revision IS NOT NULL)), CONSTRAINT "CHK_files_size" CHECK (size_bytes > 0), CONSTRAINT "PK_6c16b9093a142e0e7613b04a3d9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_files_storage_key" ON "files" ("storage_key") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_files_activity_revision" ON "files" ("activity_id", "revision") `,
    );
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(`ALTER TABLE "activities" ADD "sla_due_date" date`);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_8e50d41cdf60e482cb240febf2c" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_4e8159df1be974b26f54b2e3df8" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_4e8159df1be974b26f54b2e3df8"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_8e50d41cdf60e482cb240febf2c"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN "sla_due_date"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_activity_revision"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_files_storage_key"`);
    await queryRunner.query(`DROP TABLE "files"`);
    await queryRunner.query(`DROP TYPE "public"."file_status"`);
    await queryRunner.query(`DROP TYPE "public"."file_kind"`);
  }
}
