import { MigrationInterface, QueryRunner } from 'typeorm';

export class PasswordsAndSignupLinks1796630486897 implements MigrationInterface {
  name = 'PasswordsAndSignupLinks1796630486897';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "signup_links" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "token" character varying(64) NOT NULL, "label" character varying(120), "company_id" uuid, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "max_uses" integer, "uses" integer NOT NULL DEFAULT '0', "revoked_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_signup_links_uses" CHECK (uses >= 0 AND (max_uses IS NULL OR max_uses > 0)), CONSTRAINT "PK_dce12234587a4a8453542da2118" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_signup_links_token" ON "signup_links" ("token") `,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "must_change_password" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "signup_links" ADD CONSTRAINT "FK_4eedfdde578705db2fbb0fa8341" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "signup_links" DROP CONSTRAINT "FK_4eedfdde578705db2fbb0fa8341"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "must_change_password"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_signup_links_token"`);
    await queryRunner.query(`DROP TABLE "signup_links"`);
  }
}
