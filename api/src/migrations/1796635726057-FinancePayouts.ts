import { MigrationInterface, QueryRunner } from 'typeorm';

export class FinancePayouts1796635726057 implements MigrationInterface {
  name = 'FinancePayouts1796635726057';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "payouts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "partner_id" uuid NOT NULL, "month" character(7) NOT NULL, "paid_on" date NOT NULL, "total_cents" integer NOT NULL, "items_count" integer NOT NULL, "notes" character varying(500), "cancel_reason" character varying(500), CONSTRAINT "CHK_payouts_total" CHECK (total_cents >= 0 AND items_count > 0), CONSTRAINT "CHK_payouts_month" CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'), CONSTRAINT "PK_76855dc4f0a6c18c72eea302e87" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_payouts_month" ON "payouts" ("month") `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_payouts_partner_month" ON "payouts" ("partner_id", "month") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "payout_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "payout_id" uuid NOT NULL, "activity_id" uuid NOT NULL, "amount_cents" integer NOT NULL, CONSTRAINT "CHK_payout_items_amount" CHECK (amount_cents > 0), CONSTRAINT "PK_35112a1761045ac8fae40784723" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_payout_items_payout" ON "payout_items" ("payout_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_payout_items_activity" ON "payout_items" ("activity_id") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" ADD "price_cents" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" ADD CONSTRAINT "CHK_project_deliverables_price" CHECK (price_cents BETWEEN 0 AND 100000000)`,
    );
    await queryRunner.query(
      `ALTER TABLE "payouts" ADD CONSTRAINT "FK_032f4689f723d00267cf7467b7a" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payout_items" ADD CONSTRAINT "FK_0ef10ae484de827950316e7f81e" FOREIGN KEY ("payout_id") REFERENCES "payouts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "payout_items" ADD CONSTRAINT "FK_aeb2a6a34d31ba4fd107fa7f070" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "payout_items" DROP CONSTRAINT "FK_aeb2a6a34d31ba4fd107fa7f070"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payout_items" DROP CONSTRAINT "FK_0ef10ae484de827950316e7f81e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "payouts" DROP CONSTRAINT "FK_032f4689f723d00267cf7467b7a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" DROP CONSTRAINT "CHK_project_deliverables_price"`,
    );
    await queryRunner.query(`ALTER TABLE "project_deliverables" DROP COLUMN "price_cents"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_payout_items_activity"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_payout_items_payout"`);
    await queryRunner.query(`DROP TABLE "payout_items"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_payouts_partner_month"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_payouts_month"`);
    await queryRunner.query(`DROP TABLE "payouts"`);
  }
}
