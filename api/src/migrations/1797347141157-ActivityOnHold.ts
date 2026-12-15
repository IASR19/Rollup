import { MigrationInterface, QueryRunner } from 'typeorm';

export class ActivityOnHold1797347141157 implements MigrationInterface {
  name = 'ActivityOnHold1797347141157';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_partner_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_project_state"`);
    await queryRunner.query(`ALTER TYPE "public"."activity_state" RENAME TO "activity_state_old"`);
    await queryRunner.query(
      `CREATE TYPE "public"."activity_state" AS ENUM('BLOCKED', 'ON_HOLD', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
    );
    await queryRunner.query(`ALTER TABLE "activities" ALTER COLUMN "state" DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE "activities" ALTER COLUMN "state" TYPE "public"."activity_state" USING "state"::"text"::"public"."activity_state"`,
    );
    await queryRunner.query(`ALTER TABLE "activities" ALTER COLUMN "state" SET DEFAULT 'BLOCKED'`);
    await queryRunner.query(`DROP TYPE "public"."activity_state_old"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_events_project_to"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_from_state" RENAME TO "activity_event_from_state_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_from_state" AS ENUM('BLOCKED', 'ON_HOLD', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "from_state" TYPE "public"."activity_event_from_state" USING "from_state"::"text"::"public"."activity_event_from_state"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_from_state_old"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_to_state" RENAME TO "activity_event_to_state_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_to_state" AS ENUM('BLOCKED', 'ON_HOLD', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED', 'PRE_COMPLETED', 'NOT_APPLICABLE')`,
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
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_events_project_to"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_project_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_partner_state"`);
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_to_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'NOT_APPLICABLE', 'PRE_COMPLETED', 'SENT_TO_CLIENT', 'TODO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "to_state" TYPE "public"."activity_event_to_state_old" USING "to_state"::"text"::"public"."activity_event_to_state_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_to_state"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_to_state_old" RENAME TO "activity_event_to_state"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_from_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'NOT_APPLICABLE', 'PRE_COMPLETED', 'SENT_TO_CLIENT', 'TODO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ALTER COLUMN "from_state" TYPE "public"."activity_event_from_state_old" USING "from_state"::"text"::"public"."activity_event_from_state_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."activity_event_from_state"`);
    await queryRunner.query(
      `ALTER TYPE "public"."activity_event_from_state_old" RENAME TO "activity_event_from_state"`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activity_events_project_to" ON "activity_events" ("created_at", "project_id", "to_state") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_state_old" AS ENUM('APPROVED', 'BLOCKED', 'CLIENT_APPROVED', 'DELIVERED', 'IN_PROGRESS', 'IN_REVIEW', 'NOT_APPLICABLE', 'PRE_COMPLETED', 'SENT_TO_CLIENT', 'TODO')`,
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
  }
}
