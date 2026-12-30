import { MigrationInterface, QueryRunner } from 'typeorm';

export class ActivityComments1798653558407 implements MigrationInterface {
  name = 'ActivityComments1798653558407';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "activity_comments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "activity_id" uuid NOT NULL, "revision" integer NOT NULL, "body" text NOT NULL, CONSTRAINT "PK_482bdd7c57a54d6b9c8312c81b5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activity_comments_activity" ON "activity_comments" ("activity_id", "created_at") `,
    );
    await queryRunner.query(`ALTER TABLE "ai_reviews" ADD "delivery_note" text`);
    await queryRunner.query(
      `ALTER TABLE "activity_comments" ADD CONSTRAINT "FK_cad969263a33048ee27bce80ad2" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "activity_comments" DROP CONSTRAINT "FK_cad969263a33048ee27bce80ad2"`,
    );
    await queryRunner.query(`ALTER TABLE "ai_reviews" DROP COLUMN "delivery_note"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_comments_activity"`);
    await queryRunner.query(`DROP TABLE "activity_comments"`);
  }
}
