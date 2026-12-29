import { MigrationInterface, QueryRunner } from 'typeorm';

export class ClientReports1798518680531 implements MigrationInterface {
  name = 'ClientReports1798518680531';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "client_reports" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "project_id" uuid NOT NULL, "eml" text, CONSTRAINT "PK_dfa3df4bb28e57633e4c1034c5f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_client_reports_project" ON "client_reports" ("project_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "client_report_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "report_id" uuid NOT NULL, "activity_id" uuid NOT NULL, "sent_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_8dee9cef917016f083d82fa7542" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_client_report_items_send" ON "client_report_items" ("activity_id", "sent_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_client_report_items_report" ON "client_report_items" ("report_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "client_reports" ADD CONSTRAINT "FK_30eb0b1d93225d270502c7d0f6f" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_report_items" ADD CONSTRAINT "FK_d8415ee1e32a1a2e7a9bd5c4980" FOREIGN KEY ("report_id") REFERENCES "client_reports"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_report_items" ADD CONSTRAINT "FK_bf77de35c45bb5c04f0ded4356e" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    // Everything sent to the client up to 27/12/2026 (São Paulo) was already reported by e-mail:
    // one report per project, without a draft.
    await queryRunner.query(
      `INSERT INTO "client_reports" ("project_id", "created_at")
             SELECT DISTINCT "project_id", '2026-12-27T23:59:59-03:00'::timestamptz
               FROM "activities" WHERE "deleted_at" IS NULL AND "sent_at" < '2026-12-28T00:00:00-03:00'`,
    );
    await queryRunner.query(
      `INSERT INTO "client_report_items" ("report_id", "activity_id", "sent_at")
             SELECT r."id", a."id", a."sent_at"
               FROM "activities" a JOIN "client_reports" r ON r."project_id" = a."project_id"
              WHERE a."deleted_at" IS NULL AND a."sent_at" < '2026-12-28T00:00:00-03:00'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "client_report_items" DROP CONSTRAINT "FK_bf77de35c45bb5c04f0ded4356e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_report_items" DROP CONSTRAINT "FK_d8415ee1e32a1a2e7a9bd5c4980"`,
    );
    await queryRunner.query(
      `ALTER TABLE "client_reports" DROP CONSTRAINT "FK_30eb0b1d93225d270502c7d0f6f"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_client_report_items_report"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_client_report_items_send"`);
    await queryRunner.query(`DROP TABLE "client_report_items"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_client_reports_project"`);
    await queryRunner.query(`DROP TABLE "client_reports"`);
  }
}
