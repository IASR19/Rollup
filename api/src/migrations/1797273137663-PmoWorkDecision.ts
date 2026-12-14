import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * "Fazer?" of the Painel PMO (internal control): the decision on pmo_sites, its history
 * (pmo_site_notes) and a new kind of file (PMO_NOTE) tied to a note. Generated, then adjusted by
 * hand as in AuxDocsAndProjectExecutors: the file kind enum is rebuilt with its two CHECKs dropped
 * and added back (CHK_files_scope now lets PMO_NOTE belong to neither a project nor a site;
 * TypeORM compares CHECKs by name and does not see the new text).
 */

export class PmoWorkDecision1797273137663 implements MigrationInterface {
  name = 'PmoWorkDecision1797273137663';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "pmo_site_notes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "pmo_site_id" uuid NOT NULL, "kind" character varying(4) NOT NULL, "text" text, "said_by" character varying(120), "said_on" date, CONSTRAINT "CHK_pmo_site_notes_kind" CHECK (kind IN ('SKIP', 'DO', 'NOTE')), CONSTRAINT "PK_6926a0b9493fb503c9f5ee29344" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_pmo_site_notes_site" ON "pmo_site_notes" ("pmo_site_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD "work_decision" character varying(4) NOT NULL DEFAULT 'DO'`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD "work_decision_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "pmo_sites" ADD "work_decision_by" uuid`);
    await queryRunner.query(`ALTER TABLE "files" ADD "pmo_note_id" uuid`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_submission"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_scope"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_aux_folder"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_aux_folder"`);
    await queryRunner.query(`ALTER TYPE "public"."file_kind" RENAME TO "file_kind_old"`);
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind" AS ENUM('INPUT_PACKAGE', 'SUBMISSION', 'REVIEW_ATTACHMENT', 'PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC', 'PMO_NOTE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ALTER COLUMN "kind" TYPE "public"."file_kind" USING "kind"::"text"::"public"."file_kind"`,
    );
    await queryRunner.query(`DROP TYPE "public"."file_kind_old"`);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_submission" CHECK (kind <> 'SUBMISSION' OR (activity_id IS NOT NULL AND revision IS NOT NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_scope" CHECK ((kind IN ('PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC') AND project_id IS NOT NULL AND site_id IS NULL) OR (kind = 'PMO_NOTE' AND project_id IS NULL AND site_id IS NULL) OR (kind NOT IN ('PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC', 'PMO_NOTE') AND site_id IS NOT NULL))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_files_pmo_note" ON "files" ("pmo_note_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_files_aux_folder" ON "files" ("project_id", "aux_folder_id") WHERE kind = 'AUX_DOC'`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_aux_folder" CHECK (aux_folder_id IS NULL OR kind = 'AUX_DOC')`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD CONSTRAINT "CHK_pmo_sites_work_decision" CHECK (work_decision IN ('DO', 'SKIP'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_pmo_note" CHECK (pmo_note_id IS NULL OR kind = 'PMO_NOTE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD CONSTRAINT "FK_702741e19fea946a95405bd5c79" FOREIGN KEY ("work_decision_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_site_notes" ADD CONSTRAINT "FK_7de3c18bee96e87bdbefd38dc97" FOREIGN KEY ("pmo_site_id") REFERENCES "pmo_sites"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_site_notes" ADD CONSTRAINT "FK_554d2e8ab8cb50de55337f19cc6" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_8a0858205f69a82e2b474c11f45" FOREIGN KEY ("pmo_note_id") REFERENCES "pmo_site_notes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_8a0858205f69a82e2b474c11f45"`);
    await queryRunner.query(
      `ALTER TABLE "pmo_site_notes" DROP CONSTRAINT "FK_554d2e8ab8cb50de55337f19cc6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_site_notes" DROP CONSTRAINT "FK_7de3c18bee96e87bdbefd38dc97"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" DROP CONSTRAINT "FK_702741e19fea946a95405bd5c79"`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_pmo_note"`);
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" DROP CONSTRAINT "CHK_pmo_sites_work_decision"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_pmo_note"`);
    await queryRunner.query(`DELETE FROM "files" WHERE "kind" = 'PMO_NOTE'`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_aux_folder"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_aux_folder"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_scope"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_submission"`);
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind_old" AS ENUM('INPUT_PACKAGE', 'SUBMISSION', 'REVIEW_ATTACHMENT', 'PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC')`,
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
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_scope" CHECK ((kind IN ('PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC') AND project_id IS NOT NULL AND site_id IS NULL) OR (kind NOT IN ('PREMISES', 'CHAT_ATTACHMENT', 'AUX_DOC') AND site_id IS NOT NULL))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_files_aux_folder" ON "files" ("project_id", "aux_folder_id") WHERE kind = 'AUX_DOC'`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_aux_folder" CHECK (aux_folder_id IS NULL OR kind = 'AUX_DOC')`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP COLUMN "pmo_note_id"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "work_decision_by"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "work_decision_at"`);
    await queryRunner.query(`ALTER TABLE "pmo_sites" DROP COLUMN "work_decision"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_pmo_site_notes_site"`);
    await queryRunner.query(`DROP TABLE "pmo_site_notes"`);
  }
}
