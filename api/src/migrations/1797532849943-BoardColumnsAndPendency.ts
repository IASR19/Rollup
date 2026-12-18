import { MigrationInterface, QueryRunner } from 'typeorm';

export class BoardColumnsAndPendency1797532849943 implements MigrationInterface {
  name = 'BoardColumnsAndPendency1797532849943';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "board_columns" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "title" character varying(60) NOT NULL, "base_state" character varying(20) NOT NULL, "put_roles" text array NOT NULL DEFAULT '{}', "put_user_ids" uuid array NOT NULL DEFAULT '{}', "view_roles" text array NOT NULL DEFAULT '{}', "view_user_ids" uuid array NOT NULL DEFAULT '{}', "take_roles" text array NOT NULL DEFAULT '{}', "take_user_ids" uuid array NOT NULL DEFAULT '{}', "requires" text array NOT NULL DEFAULT '{}', "fields" jsonb NOT NULL DEFAULT '[]', CONSTRAINT "PK_e3da51ad65560ca495d3a621d32" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_board_columns_project" ON "board_columns" ("project_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "project_boards" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "column_order" text array NOT NULL, CONSTRAINT "PK_dbfaf96d2b4448a072fa3008962" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_project_boards_project" ON "project_boards" ("project_id") `,
    );
    await queryRunner.query(`ALTER TABLE "activities" ADD "board_column_id" uuid`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "raised_on" date`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "reported_to" character varying(160)`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "paused_state" character varying(20)`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "solved_by" character varying(160)`);
    await queryRunner.query(`ALTER TABLE "issues" ADD "solved_on" date`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_partner_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_project_state"`);
    await queryRunner.query(`ALTER TYPE "public"."activity_state" RENAME TO "activity_state_old"`);
    await queryRunner.query(
      `CREATE TYPE "public"."activity_state" AS ENUM('BLOCKED', 'ON_HOLD', 'TODO', 'IN_PROGRESS', 'PENDING', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
    );
    await queryRunner.query(`ALTER TABLE "activities" ALTER COLUMN "state" DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE "activities" ALTER COLUMN "state" TYPE "public"."activity_state" USING "state"::"text"::"public"."activity_state"`,
    );
    await queryRunner.query(`ALTER TABLE "activities" ALTER COLUMN "state" SET DEFAULT 'BLOCKED'`);
    await queryRunner.query(`DROP TYPE "public"."activity_state_old"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_events_project_to"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_kind" RENAME TO "activity_event_kind_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_kind" AS ENUM('STATE', 'ASSIGN', 'DATES', 'FORECAST', 'RELEASE', 'FLOW', 'COLUMN')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "kind" TYPE "public"."activity_event_kind" USING "kind"::"text"::"public"."activity_event_kind"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_kind_old"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_from_state" RENAME TO "activity_event_from_state_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_from_state" AS ENUM('BLOCKED', 'ON_HOLD', 'TODO', 'IN_PROGRESS', 'PENDING', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "from_state" TYPE "public"."activity_event_from_state" USING "from_state"::"text"::"public"."activity_event_from_state"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_from_state_old"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_to_state" RENAME TO "activity_event_to_state_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_to_state" AS ENUM('BLOCKED', 'ON_HOLD', 'TODO', 'IN_PROGRESS', 'PENDING', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "to_state" TYPE "public"."activity_event_to_state" USING "to_state"::"text"::"public"."activity_event_to_state"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_to_state_old"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_board_column" ON "activities" ("board_column_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_partner_state" ON "activities" ("partner_id", "state") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_project_state" ON "activities" ("project_id", "state") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activity_events_project_to" ON "activity_events" ("project_id", "to_state", "created_at") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_issues_activity_pausing" ON "issues" ("activity_id") WHERE paused_state IS NOT NULL AND status = 'OPEN' AND deleted_at IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "board_columns" ADD CONSTRAINT "FK_7c488c7bbd2da68f4043dc9145e" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_boards" ADD CONSTRAINT "FK_cdf6eaadac68092c6e510f9767e" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD CONSTRAINT "FK_6d56c3db95c1ce623c708ccba68" FOREIGN KEY ("board_column_id") REFERENCES "board_columns"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "activities" DROP CONSTRAINT "FK_6d56c3db95c1ce623c708ccba68"`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_boards" DROP CONSTRAINT "FK_cdf6eaadac68092c6e510f9767e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "board_columns" DROP CONSTRAINT "FK_7c488c7bbd2da68f4043dc9145e"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_issues_activity_pausing"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_events_project_to"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_project_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_partner_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_board_column"`);
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_to_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'NOT_APPLICABLE', 'ON_HOLD', 'PRE_COMPLETED', 'SENT_TO_CLIENT', 'TODO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "to_state" TYPE "public"."activity_event_to_state_old" USING "to_state"::"text"::"public"."activity_event_to_state_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_to_state"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_to_state_old" RENAME TO "activity_event_to_state"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_from_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'NOT_APPLICABLE', 'ON_HOLD', 'PRE_COMPLETED', 'SENT_TO_CLIENT', 'TODO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "from_state" TYPE "public"."activity_event_from_state_old" USING "from_state"::"text"::"public"."activity_event_from_state_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_from_state"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_from_state_old" RENAME TO "activity_event_from_state"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_kind_old" AS ENUM('ASSIGN', 'DATES', 'FLOW', 'FORECAST', 'RELEASE', 'STATE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "kind" TYPE "public"."activity_event_kind_old" USING "kind"::"text"::"public"."activity_event_kind_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_kind"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_kind_old" RENAME TO "activity_event_kind"`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activity_events_project_to" ON "activity_events" ("created_at", "project_id", "to_state") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'NOT_APPLICABLE', 'ON_HOLD', 'PRE_COMPLETED', 'SENT_TO_CLIENT', 'TODO')`,
    );
    await queryRunner.query(`ALTER TABLE "activities" ALTER COLUMN "state" DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE "activities" ALTER COLUMN "state" TYPE "public"."activity_state_old" USING "state"::"text"::"public"."activity_state_old"`,
    );
    await queryRunner.query(`ALTER TABLE "activities" ALTER COLUMN "state" SET DEFAULT 'BLOCKED'`);
    await queryRunner.query(`DROP TYPE "public"."activity_state"`);
    await queryRunner.query(`ALTER TYPE "public"."activity_state_old" RENAME TO "activity_state"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_project_state" ON "activities" ("project_id", "state") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_partner_state" ON "activities" ("partner_id", "state") `,
    );
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "solved_on"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "solved_by"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "paused_state"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "reported_to"`);
    await queryRunner.query(`ALTER TABLE "issues" DROP COLUMN "raised_on"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN "board_column_id"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_project_boards_project"`);
    await queryRunner.query(`DROP TABLE "project_boards"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_board_columns_project"`);
    await queryRunner.query(`DROP TABLE "board_columns"`);
  }
}
