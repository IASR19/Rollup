import { MigrationInterface, QueryRunner } from 'typeorm';

export class RollupBotChat1796843496328 implements MigrationInterface {
  name = 'RollupBotChat1796843496328';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "chat_conversations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "user_id" uuid NOT NULL, "project_id" uuid NOT NULL, "last_read_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_ff117d9f57807c4f2e3034a39f3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_chat_conversations_user_project" ON "chat_conversations" ("user_id", "project_id") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(`CREATE TYPE "public"."chat_message_role" AS ENUM('USER', 'BOT')`);
    await queryRunner.query(
      `CREATE TYPE "public"."chat_message_status" AS ENUM('QUEUED', 'PROCESSING', 'DONE', 'FAILED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "chat_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "conversation_id" uuid NOT NULL, "role" "public"."chat_message_role" NOT NULL, "text" text NOT NULL DEFAULT '', "reply_to_id" uuid, "status" "public"."chat_message_status", "error_code" character varying(40), "attempts" integer NOT NULL DEFAULT '0', "locked_until" TIMESTAMP WITH TIME ZONE, "requested_at" TIMESTAMP WITH TIME ZONE, "started_at" TIMESTAMP WITH TIME ZONE, "finished_at" TIMESTAMP WITH TIME ZONE, "model" character varying(60), "input_tokens" integer, "output_tokens" integer, "premises_file_ids" uuid array NOT NULL DEFAULT '{}', CONSTRAINT "CHK_chat_messages_role" CHECK ((role = 'USER' AND status IS NOT NULL AND requested_at IS NOT NULL AND reply_to_id IS NULL) OR (role = 'BOT' AND status IS NULL AND reply_to_id IS NOT NULL)), CONSTRAINT "PK_40c55ee0e571e268b0d3cd37d10" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_chat_messages_queue" ON "chat_messages" ("status", "requested_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_chat_messages_conversation" ON "chat_messages" ("conversation_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "ai_remote_files" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "file_id" uuid NOT NULL, "remote_id" character varying(120) NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d2d788555e66ccac9c67d3c5991" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ai_remote_files_file" ON "ai_remote_files" ("file_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "app_settings" ADD "ai_chat_daily_limit" integer NOT NULL DEFAULT '30'`,
    );
    await queryRunner.query(`ALTER TABLE "users" ADD "chat_project_id" uuid`);
    await queryRunner.query(`ALTER TABLE "files" ADD "chat_message_id" uuid`);
    await queryRunner.query(`ALTER TABLE "ai_usage_entries" ADD "chat_message_id" uuid`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    // The CHECKs compare "kind" with literals: drop them while the enum is swapped.
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_submission"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_scope"`);
    await queryRunner.query(`ALTER TYPE "public"."file_kind" RENAME TO "file_kind_old"`);
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind" AS ENUM('INPUT_PACKAGE', 'SUBMISSION', 'REVIEW_ATTACHMENT', 'PREMISES', 'CHAT_ATTACHMENT')`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ALTER COLUMN "kind" TYPE "public"."file_kind" USING "kind"::"text"::"public"."file_kind"`,
    );
    await queryRunner.query(`DROP TYPE "public"."file_kind_old"`);
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_submission" CHECK (kind <> 'SUBMISSION' OR (activity_id IS NOT NULL AND revision IS NOT NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_scope" CHECK ((kind IN ('PREMISES', 'CHAT_ATTACHMENT') AND project_id IS NOT NULL AND site_id IS NULL) OR (kind NOT IN ('PREMISES', 'CHAT_ATTACHMENT') AND site_id IS NOT NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" DROP CONSTRAINT "FK_0ddd88aaf5a2d2d6a6bf7b09a26"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" ALTER COLUMN "ai_review_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_files_chat_message" ON "files" ("chat_message_id") `,
    );
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_usage_entries_chat_message" ON "ai_usage_entries" ("chat_message_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "app_settings" ADD CONSTRAINT "CHK_app_settings_chat_limit" CHECK (ai_chat_daily_limit BETWEEN 1 AND 500)`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" ADD CONSTRAINT "CHK_ai_usage_entries_owner" CHECK (num_nonnulls(ai_review_id, chat_message_id) = 1)`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_15362dd7095f008006939ac6e43" FOREIGN KEY ("chat_project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_conversations" ADD CONSTRAINT "FK_7f9e5689ad3d7f45172fc156fbf" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_conversations" ADD CONSTRAINT "FK_e49dcd93d3f2653f21dff81e180" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_messages" ADD CONSTRAINT "FK_3d623662d4ee1219b23cf61e649" FOREIGN KEY ("conversation_id") REFERENCES "chat_conversations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_messages" ADD CONSTRAINT "FK_46d19cf514d5c46a1f15598cf1c" FOREIGN KEY ("reply_to_id") REFERENCES "chat_messages"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "files" ADD CONSTRAINT "FK_1c9294ce3a1de961bd5105674d1" FOREIGN KEY ("chat_message_id") REFERENCES "chat_messages"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_remote_files" ADD CONSTRAINT "FK_9765f42b575897600751210d515" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" ADD CONSTRAINT "FK_0ddd88aaf5a2d2d6a6bf7b09a26" FOREIGN KEY ("ai_review_id") REFERENCES "ai_reviews"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" ADD CONSTRAINT "FK_c8cbea4b6ee147cc3b8d28de326" FOREIGN KEY ("chat_message_id") REFERENCES "chat_messages"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Going back loses the Rollup Bot: its ledger entries and attachments have no place in the old schema.
    await queryRunner.query(`DELETE FROM "ai_usage_entries" WHERE "chat_message_id" IS NOT NULL`);
    await queryRunner.query(
      `DELETE FROM "ai_remote_files" r USING "files" f WHERE f."id" = r."file_id" AND f."kind" = 'CHAT_ATTACHMENT'`,
    );
    await queryRunner.query(`DELETE FROM "files" WHERE "kind" = 'CHAT_ATTACHMENT'`);
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" DROP CONSTRAINT "FK_c8cbea4b6ee147cc3b8d28de326"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" DROP CONSTRAINT "FK_0ddd88aaf5a2d2d6a6bf7b09a26"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_remote_files" DROP CONSTRAINT "FK_9765f42b575897600751210d515"`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "FK_1c9294ce3a1de961bd5105674d1"`);
    await queryRunner.query(
      `ALTER TABLE "chat_messages" DROP CONSTRAINT "FK_46d19cf514d5c46a1f15598cf1c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_messages" DROP CONSTRAINT "FK_3d623662d4ee1219b23cf61e649"`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_conversations" DROP CONSTRAINT "FK_e49dcd93d3f2653f21dff81e180"`,
    );
    await queryRunner.query(
      `ALTER TABLE "chat_conversations" DROP CONSTRAINT "FK_7f9e5689ad3d7f45172fc156fbf"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_15362dd7095f008006939ac6e43"`);
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" DROP CONSTRAINT "CHK_ai_usage_entries_owner"`,
    );
    await queryRunner.query(
      `ALTER TABLE "app_settings" DROP CONSTRAINT "CHK_app_settings_chat_limit"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_ai_usage_entries_chat_message"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_site_kind"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_files_chat_message"`);
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" ALTER COLUMN "ai_review_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" ADD CONSTRAINT "FK_0ddd88aaf5a2d2d6a6bf7b09a26" FOREIGN KEY ("ai_review_id") REFERENCES "ai_reviews"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_scope"`);
    await queryRunner.query(`ALTER TABLE "files" DROP CONSTRAINT "CHK_files_submission"`);
    await queryRunner.query(
      `CREATE TYPE "public"."file_kind_old" AS ENUM('INPUT_PACKAGE', 'SUBMISSION', 'REVIEW_ATTACHMENT', 'PREMISES')`,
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
      `ALTER TABLE "files" ADD CONSTRAINT "CHK_files_scope" CHECK ((kind = 'PREMISES' AND project_id IS NOT NULL AND site_id IS NULL) OR (kind <> 'PREMISES' AND site_id IS NOT NULL))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_files_site_kind" ON "files" ("site_id", "kind") `);
    await queryRunner.query(`ALTER TABLE "ai_usage_entries" DROP COLUMN "chat_message_id"`);
    await queryRunner.query(`ALTER TABLE "files" DROP COLUMN "chat_message_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "chat_project_id"`);
    await queryRunner.query(`ALTER TABLE "app_settings" DROP COLUMN "ai_chat_daily_limit"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_ai_remote_files_file"`);
    await queryRunner.query(`DROP TABLE "ai_remote_files"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_chat_messages_conversation"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_chat_messages_queue"`);
    await queryRunner.query(`DROP TABLE "chat_messages"`);
    await queryRunner.query(`DROP TYPE "public"."chat_message_status"`);
    await queryRunner.query(`DROP TYPE "public"."chat_message_role"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_chat_conversations_user_project"`);
    await queryRunner.query(`DROP TABLE "chat_conversations"`);
  }
}
