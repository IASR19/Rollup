import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReviewsIssuesNotifications1796624935183 implements MigrationInterface {
  name = 'ReviewsIssuesNotifications1796624935183';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TYPE "public"."review_stage" AS ENUM('INTERNAL', 'CLIENT')`);
    await queryRunner.query(
      `CREATE TYPE "public"."review_outcome" AS ENUM('APPROVED', 'REJECTED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "reviews" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "activity_id" uuid NOT NULL, "project_id" uuid NOT NULL, "site_id" uuid NOT NULL, "partner_id" uuid, "deliverable_type_id" uuid NOT NULL, "revision" integer NOT NULL, "stage" "public"."review_stage" NOT NULL, "outcome" "public"."review_outcome" NOT NULL, "rejection_category_id" uuid, "reason" text, "checklist" jsonb, CONSTRAINT "PK_231ae565c273ee700b283f15c1d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reviews_project_stage" ON "reviews" ("project_id", "stage", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reviews_activity" ON "reviews" ("activity_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."issue_owner" AS ENUM('PARTNER', 'ROLLUP', 'CLIENT')`,
    );
    await queryRunner.query(`CREATE TYPE "public"."issue_status" AS ENUM('OPEN', 'RESOLVED')`);
    await queryRunner.query(
      `CREATE TABLE "issues" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "site_id" uuid NOT NULL, "activity_id" uuid, "title" character varying(160) NOT NULL, "description" text, "owner" "public"."issue_owner" NOT NULL, "status" "public"."issue_status" NOT NULL DEFAULT 'OPEN', "due_date" date, "resolved_at" TIMESTAMP WITH TIME ZONE, "resolved_by" uuid, "resolution" text, CONSTRAINT "PK_9d8ecbbeff46229c700f0449257" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_issues_activity" ON "issues" ("activity_id") `);
    await queryRunner.query(`CREATE INDEX "IDX_issues_site" ON "issues" ("site_id") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_issues_project_status" ON "issues" ("project_id", "status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "user_id" uuid NOT NULL, "kind" character varying(40) NOT NULL, "title" character varying(200) NOT NULL, "body" text, "link" character varying(300), "read_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_6a72c3c0f683f6462415e653c3a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_unread" ON "notifications" ("user_id") WHERE read_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_user" ON "notifications" ("user_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" ADD CONSTRAINT "FK_f685cc6413eef0ae1dcfb44251a" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "issues" ADD CONSTRAINT "FK_55d269ab5a05eddbfecea6e536c" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "issues" ADD CONSTRAINT "FK_6713db5b35d73a30ac29df45685" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "issues" DROP CONSTRAINT "FK_6713db5b35d73a30ac29df45685"`,
    );
    await queryRunner.query(
      `ALTER TABLE "issues" DROP CONSTRAINT "FK_55d269ab5a05eddbfecea6e536c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "reviews" DROP CONSTRAINT "FK_f685cc6413eef0ae1dcfb44251a"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_notifications_user"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_notifications_unread"`);
    await queryRunner.query(`DROP TABLE "notifications"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_issues_project_status"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_issues_site"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_issues_activity"`);
    await queryRunner.query(`DROP TABLE "issues"`);
    await queryRunner.query(`DROP TYPE "public"."issue_status"`);
    await queryRunner.query(`DROP TYPE "public"."issue_owner"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_reviews_activity"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_reviews_project_stage"`);
    await queryRunner.query(`DROP TABLE "reviews"`);
    await queryRunner.query(`DROP TYPE "public"."review_outcome"`);
    await queryRunner.query(`DROP TYPE "public"."review_stage"`);
  }
}
