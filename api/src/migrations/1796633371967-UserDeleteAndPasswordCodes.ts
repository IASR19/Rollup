import { MigrationInterface, QueryRunner } from 'typeorm';

export class UserDeleteAndPasswordCodes1796633371967 implements MigrationInterface {
  name = 'UserDeleteAndPasswordCodes1796633371967';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Written by hand: TypeORM does not compare the WHERE of partial indexes. Deleted users and
    // executors (logical delete) free their e-mail, executor login and CNPJ/CPF.
    await queryRunner.query(`DROP INDEX "public"."UQ_users_email"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_users_email" ON "users" ("email") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_users_partner"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_users_partner" ON "users" ("partner_id") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_partners_document"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_partners_document" ON "partners" ("document") WHERE document IS NOT NULL AND deleted_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "password_change_codes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "user_id" uuid NOT NULL, "code_hash" character varying(64) NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "attempts" integer NOT NULL DEFAULT '0', "used_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_password_change_codes_attempts" CHECK (attempts >= 0), CONSTRAINT "PK_f06d8c4f71efa314637d1f1fac9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_password_change_codes_user" ON "password_change_codes" ("user_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "password_change_codes" ADD CONSTRAINT "FK_bd32da4d19474783e7c3d41e18f" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "password_change_codes" DROP CONSTRAINT "FK_bd32da4d19474783e7c3d41e18f"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_password_change_codes_user"`);
    await queryRunner.query(`DROP TABLE "password_change_codes"`);
    // Fails if a deleted and an active record share a value; resolve those rows first.
    await queryRunner.query(`DROP INDEX "public"."UQ_partners_document"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_partners_document" ON "partners" ("document") WHERE document IS NOT NULL`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_users_partner"`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_users_partner" ON "users" ("partner_id") `);
    await queryRunner.query(`DROP INDEX "public"."UQ_users_email"`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_users_email" ON "users" ("email") `);
  }
}
