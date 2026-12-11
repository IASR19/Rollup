import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Executors linked to projects without a task (project_partners) and the projects' "Docs
 * auxiliares": nested folders (aux_folders) and a new kind of file (AUX_DOC) that belongs to the
 * project and sits in a folder. Generated, then adjusted by hand: the file kind enum is rebuilt
 * with its two CHECKs dropped and added back (CHK_files_scope now lets AUX_DOC belong to a project;
 * TypeORM compares CHECKs by name and does not see the new text).
 */
export class AuxDocsAndProjectExecutors1797021646642 implements MigrationInterface {
  name = 'AuxDocsAndProjectExecutors1797021646642';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "project_partners" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "project_id" uuid NOT NULL, "partner_id" uuid NOT NULL, CONSTRAINT "PK_729fc4affe7ccdd99b26d049253" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_partners_partner" ON "project_partners" ("partner_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_project_partners" ON "project_partners" ("project_id", "partner_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "aux_folders" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "parent_id" uuid, "name" character varying(120) NOT NULL, "deleted_by" uuid, CONSTRAINT "PK_b5785d1ef32b8f7acb89422ec53" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_aux_folders_project" ON "aux_folders" ("project_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_aux_folders_child_name" ON "aux_folders" ("parent_id", "name") WHERE parent_id IS NOT NULL AND deleted_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_aux_folders_root_name" ON "aux_folders" ("project_id", "name") WHERE parent_id IS NULL AND deleted_at IS NULL`,
    );
    await queryRunner.query(`ALTER TABLE "files" ADD "aux_folder_id" uuid`);

    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_submission"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_scope"`);
    await queryRunner.query(`ALTER TYPE "public"."file_kind" RENAME TO "file_kind_old"`);
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind" AS ENUM('INPUT_PACKAGE', 'SUBMISSION', 'REVIEW_ATTACHMENT', 'PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC')`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ALTER COLUMN "kind" TYPE "public"."file_kind" USING "kind"::"text"::"public"."file_kind"`,
    );
    await queryRunner.query(`DROP TYPE "public"."file_kind_old"`);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_submission" CHECK (kind <> 'SUBMISSION' OR (activity_id IS NOT NULL AND revision IS NOT NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_scope" CHECK ((kind IN ('PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC') AND project_id IS NOT NULL AND site_id IS NULL) OR (kind NOT IN ('PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC') AND site_id IS NOT NULL))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_files_aux_folder" ON "files" ("project_id", "aux_folder_id") WHERE kind = 'AUX_DOC'`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_aux_folder" CHECK (aux_folder_id IS NULL OR kind = 'AUX_DOC')`,
    );

    await queryRunner.query(
      `ALTER TABLE "project_partners" ADD CONSTRAINT "FK_b15493c0811d6f7acbb42064177" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_partners" ADD CONSTRAINT "FK_21a41d94c07f7aa33ecd0fc28f8" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "aux_folders" ADD CONSTRAINT "FK_9fbd8bef0c0c37670b004fc2b29" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "aux_folders" ADD CONSTRAINT "FK_36cdcc349548439facf9539eacd" FOREIGN KEY ("parent_id") REFERENCES "aux_folders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_ceea0ffc6baeca7fd8464b12e6d" FOREIGN KEY ("aux_folder_id") REFERENCES "aux_folders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  /** Lossy: the AUX_DOC rows go (the old enum cannot hold them); their objects stay in the bucket. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_ceea0ffc6baeca7fd8464b12e6d"`);
    await queryRunner.query(
      `ALTER TABLE "aux_folders" DROP CONSTRAINT "FK_36cdcc349548439facf9539eacd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "aux_folders" DROP CONSTRAINT "FK_9fbd8bef0c0c37670b004fc2b29"`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_partners" DROP CONSTRAINT "FK_21a41d94c07f7aa33ecd0fc28f8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_partners" DROP CONSTRAINT "FK_b15493c0811d6f7acbb42064177"`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_aux_folder"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_aux_folder"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    await queryRunner.query(`DELETE FROM "files" WHERE "kind" = 'AUX_DOC'`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_scope"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_submission"`);
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind_old" AS ENUM('INPUT_PACKAGE', 'SUBMISSION', 'REVIEW_ATTACHMENT', 'PREMISES', 'CHAT_ATTACHMENT')`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ALTER COLUMN "kind" TYPE "public"."file_kind_old" USING "kind"::"text"::"public"."file_kind_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."file_kind"`);
    await queryRunner.query(`ALTER TYPE "public"."file_kind_old" RENAME TO "file_kind"`);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_submission" CHECK (kind <> 'SUBMISSION' OR (activity_id IS NOT NULL AND revision IS NOT NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_scope" CHECK ((kind IN ('PREMISES', 'CHAT_ATTACHMENT') AND project_id IS NOT NULL AND site_id IS NULL) OR (kind NOT IN ('PREMISES', 'CHAT_ATTACHMENT') AND site_id IS NOT NULL))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(`ALTER TABLE "files" DROP COLUMN "aux_folder_id"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_aux_folders_root_name"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_aux_folders_child_name"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_aux_folders_project"`);
    await queryRunner.query(`DROP TABLE "aux_folders"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_project_partners"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_project_partners_partner"`);
    await queryRunner.query(`DROP TABLE "project_partners"`);
  }
}
