import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExecutorsAndCompanies1796625609375 implements MigrationInterface {
  name = 'ExecutorsAndCompanies1796625609375';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_users_partner"`);
    await queryRunner.query(
      `CREATE TABLE "companies" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "name" character varying(160) NOT NULL, "document" character varying(14), "notes" text, "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_d4bc3e82a314fa9e29f652c2c22" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_companies_document" ON "companies" ("document") WHERE document IS NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE "partners" DROP COLUMN "kind"`);
    await queryRunner.query(`DROP TYPE "public"."partner_kind"`);
    await queryRunner.query(`ALTER TABLE "partners" DROP COLUMN "contact_email"`);
    await queryRunner.query(`ALTER TABLE "partners" ADD "company_id" uuid`);
    await queryRunner.query(`CREATE INDEX "IDX_partners_company" ON "partners" ("company_id") `);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_users_partner" ON "users" ("partner_id") `);
    await queryRunner.query(
      `ALTER TABLE "partners" ADD CONSTRAINT "FK_f8de8ad3f9d8767da622f2b94d5" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "partners" DROP CONSTRAINT "FK_f8de8ad3f9d8767da622f2b94d5"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_users_partner"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_partners_company"`);
    await queryRunner.query(`ALTER TABLE "partners" DROP COLUMN "company_id"`);
    await queryRunner.query(`ALTER TABLE "partners" ADD "contact_email" character varying(180)`);
    await queryRunner.query(`CREATE TYPE "public"."partner_kind" AS ENUM('COMPANY', 'INDIVIDUAL')`);
    await queryRunner.query(`ALTER TABLE "partners" ADD "kind" "public"."partner_kind" NOT NULL`);
    await queryRunner.query(`DROP INDEX "public"."UQ_companies_document"`);
    await queryRunner.query(`DROP TABLE "companies"`);
    await queryRunner.query(`CREATE INDEX "IDX_users_partner" ON "users" ("partner_id") `);
  }
}
