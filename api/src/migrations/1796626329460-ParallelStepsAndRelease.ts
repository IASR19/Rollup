import { MigrationInterface, QueryRunner } from 'typeorm';

export class ParallelStepsAndRelease1796626329460 implements MigrationInterface {
  name = 'ParallelStepsAndRelease1796626329460';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "activities" ADD "delivery_released_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD "delivery_release_source" character varying(10)`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_partner_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_project_state"`);
    await queryRunner.query(`ALTER TYPE "public"."activity_state" RENAME TO "activity_state_old"`);
    await queryRunner.query(
      `CREATE TYPE "public"."activity_state" AS ENUM('BLOCKED', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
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
      `CREATE TYPE "public"."activity_event_kind" AS ENUM('STATE', 'ASSIGN', 'DATES', 'FORECAST', 'RELEASE', 'FLOW')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "kind" TYPE "public"."activity_event_kind" USING "kind"::"text"::"public"."activity_event_kind"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_kind_old"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_from_state" RENAME TO "activity_event_from_state_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_from_state" AS ENUM('BLOCKED', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "from_state" TYPE "public"."activity_event_from_state" USING "from_state"::"text"::"public"."activity_event_from_state"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_from_state_old"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_to_state" RENAME TO "activity_event_to_state_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_to_state" AS ENUM('BLOCKED', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "to_state" TYPE "public"."activity_event_to_state" USING "to_state"::"text"::"public"."activity_event_to_state"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_to_state_old"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_partner_state" ON "activities" ("partner_id", "state") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_project_state" ON "activities" ("project_id", "state") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activity_events_project_to" ON "activity_events" ("project_id", "to_state", "created_at") `,
    );
    // Data: everything that was already past "Bloqueado" had its previous step done → released.
    await queryRunner.query(
      `UPDATE "activities" SET "delivery_released_at" = COALESCE("available_at", "started_at", now()), "delivery_release_source" = 'AUTO' WHERE "state" <> 'BLOCKED'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_events_project_to"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_project_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_partner_state"`);
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_to_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'SENT_TO_CLIENT', 'TODO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "to_state" TYPE "public"."activity_event_to_state_old" USING "to_state"::"text"::"public"."activity_event_to_state_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_to_state"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_to_state_old" RENAME TO "activity_event_to_state"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_from_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'SENT_TO_CLIENT', 'TODO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "from_state" TYPE "public"."activity_event_from_state_old" USING "from_state"::"text"::"public"."activity_event_from_state_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_from_state"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_from_state_old" RENAME TO "activity_event_from_state"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_kind_old" AS ENUM('ASSIGN', 'DATES', 'FORECAST', 'STATE')`,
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
      `CREATE TYPE "public"."activity_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'SENT_TO_CLIENT', 'TODO')`,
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
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN "delivery_release_source"`);
    await queryRunner.query(`ALTER TABLE "activities" DROP COLUMN "delivery_released_at"`);
  }
}
