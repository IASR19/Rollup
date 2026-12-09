import { MigrationInterface, QueryRunner } from 'typeorm';

export class AiReviews1796783557228 implements MigrationInterface {
  name = 'AiReviews1796783557228';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."ai_review_status" AS ENUM('QUEUED', 'PROCESSING', 'DONE', 'FAILED', 'WAIVED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "ai_reviews" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "activity_id" uuid NOT NULL, "file_id" uuid, "revision" integer NOT NULL, "status" "public"."ai_review_status" NOT NULL, "attempts" integer NOT NULL DEFAULT '0', "next_attempt_at" TIMESTAMP WITH TIME ZONE, "requested_by" uuid NOT NULL, "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL, "started_at" TIMESTAMP WITH TIME ZONE, "finished_at" TIMESTAMP WITH TIME ZONE, "locked_until" TIMESTAMP WITH TIME ZONE, "error_code" character varying(40), "scope_snapshot" text, "premises_file_ids" uuid array NOT NULL DEFAULT '{}', "summary" text, "scope_partial" boolean NOT NULL DEFAULT false, "model" character varying(60), "input_tokens" integer, "output_tokens" integer, "auto_delivered" boolean NOT NULL DEFAULT false, "waived_by" uuid, "waived_reason" text, CONSTRAINT "PK_f03a4ccd6247ad837ecb45aae90" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ai_reviews_activity" ON "ai_reviews" ("activity_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."ai_finding_severity" AS ENUM('IMPORTANT', 'RECOMMENDED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "ai_review_findings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "ai_review_id" uuid NOT NULL, "position" integer NOT NULL, "severity" "public"."ai_finding_severity" NOT NULL, "section" character varying(120) NOT NULL, "location" character varying(200) NOT NULL, "problem" text NOT NULL, "premise" text, "suggestion" text NOT NULL, CONSTRAINT "PK_beb5dae2d281efc9bbe98aefa3d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_review_findings_review" ON "ai_review_findings" ("ai_review_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "projects" ADD "ai_report_sheets" text array NOT NULL DEFAULT '{Capa,SetUp,Energia,GABINETE*,"Tabela de Carregamento","DIAGRAMA DE RF E BBU*"}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" ADD "ai_review_enabled" boolean NOT NULL DEFAULT false`,
    );
    // Explicit: nothing turns the AI pre-review on by itself in production.
    await queryRunner.query(`UPDATE "project_deliverables" SET "ai_review_enabled" = false`);
    await queryRunner.query(`ALTER TABLE "files" ADD "project_id" uuid`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_8e50d41cdf60e482cb240febf2c"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    // CHK_files_submission compares "kind" with a literal: drop it while the enum is swapped.
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_submission"`);
    await queryRunner.query(`ALTER TYPE "public"."file_kind" RENAME TO "file_kind_old"`);
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind" AS ENUM('INPUT_PACKAGE', 'SUBMISSION', 'REVIEW_ATTACHMENT', 'PREMISES')`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ALTER COLUMN "kind" TYPE "public"."file_kind" USING "kind"::"text"::"public"."file_kind"`,
    );
    await queryRunner.query(`DROP TYPE "public"."file_kind_old"`);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_submission" CHECK (kind <> 'SUBMISSION' OR (activity_id IS NOT NULL AND revision IS NOT NULL))`,
    );
    await queryRunner.query(`ALTER TABLE "files" ALTER COLUMN "site_id" DROP NOT NULL`);
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_scope" CHECK ((kind = 'PREMISES' AND project_id IS NOT NULL AND site_id IS NULL) OR (kind <> 'PREMISES' AND site_id IS NOT NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_8e50d41cdf60e482cb240febf2c" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_b3c17c323fdc479a109e517f138" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" ADD CONSTRAINT "FK_7c3ab2d252c9f21ae2fe3ce62b8" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" ADD CONSTRAINT "FK_024f7eead664822f16970340821" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" ADD CONSTRAINT "FK_fac02559ea7fdb37cc18250e0c7" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_review_findings" ADD CONSTRAINT "FK_f6362375d77443df280859e2068" FOREIGN KEY ("ai_review_id") REFERENCES "ai_reviews"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ai_review_findings" DROP CONSTRAINT "FK_f6362375d77443df280859e2068"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" DROP CONSTRAINT "FK_fac02559ea7fdb37cc18250e0c7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" DROP CONSTRAINT "FK_024f7eead664822f16970340821"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" DROP CONSTRAINT "FK_7c3ab2d252c9f21ae2fe3ce62b8"`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_b3c17c323fdc479a109e517f138"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_8e50d41cdf60e482cb240febf2c"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_scope"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    await queryRunner.query(`ALTER TABLE "files" ALTER COLUMN "site_id" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_submission"`);
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind_old" AS ENUM('INPUT_PACKAGE', 'REVIEW_ATTACHMENT', 'SUBMISSION')`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ALTER COLUMN "kind" TYPE "public"."file_kind_old" USING "kind"::"text"::"public"."file_kind_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."file_kind"`);
    await queryRunner.query(`ALTER TYPE "public"."file_kind_old" RENAME TO "file_kind"`);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_submission" CHECK (kind <> 'SUBMISSION' OR (activity_id IS NOT NULL AND revision IS NOT NULL))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_8e50d41cdf60e482cb240febf2c" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP COLUMN "project_id"`);
    await queryRunner.query(`ALTER TABLE "project_deliverables" DROP COLUMN "ai_review_enabled"`);
    await queryRunner.query(`ALTER TABLE "projects" DROP COLUMN "ai_report_sheets"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ai_review_findings_review"`);
    await queryRunner.query(`DROP TABLE "ai_review_findings"`);
    await queryRunner.query(`DROP TYPE "public"."ai_finding_severity"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_ai_reviews_activity"`);
    await queryRunner.query(`DROP TABLE "ai_reviews"`);
    await queryRunner.query(`DROP TYPE "public"."ai_review_status"`);
  }
}
