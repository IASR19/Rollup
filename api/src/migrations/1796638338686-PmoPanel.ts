import { MigrationInterface, QueryRunner } from 'typeorm';

export class PmoPanel1796638338686 implements MigrationInterface {
  name = 'PmoPanel1796638338686';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "pmo_imports" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "file_name" character varying(200) NOT NULL, "total" integer NOT NULL, "added" integer NOT NULL, "changed" integer NOT NULL, "unchanged" integer NOT NULL, "removed" integer NOT NULL, CONSTRAINT "PK_0f498fd4321b15f85f85e8269be" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "pmo_sites" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "pmts" character varying(60) NOT NULL, "kind" character varying(2), "site_code" character varying(40), "name" character varying(160), "uf" character varying(2), "city" character varying(120), "region" character varying(80), "tower_owner" character varying(120), "latitude" numeric(9,6), "longitude" numeric(9,6), "meta_month" character(7), "stage" character varying(60), "light" character varying(20), "days_in_stage" integer, "reference" character varying(60), "project_vendor" character varying(120), "po_equipment" character varying(3), "po_survey" character varying(3), "po_project" character varying(3), "po_installer" character varying(3), "po_integrator" character varying(3), "scope" jsonb NOT NULL, "data_hash" character(32) NOT NULL, "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL, "in_sheet" boolean NOT NULL DEFAULT true, "last_import_id" uuid NOT NULL, CONSTRAINT "CHK_pmo_sites_meta" CHECK (meta_month IS NULL OR meta_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'), CONSTRAINT "PK_a6a71c8b8b0a9fa43a7084cda71" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_pmo_sites_stage" ON "pmo_sites" ("stage") `);
    await queryRunner.query(`CREATE INDEX "IDX_pmo_sites_meta" ON "pmo_sites" ("meta_month") `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_pmo_sites_pmts" ON "pmo_sites" ("pmts") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "pmo_site_links" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "pmo_site_id" uuid NOT NULL, "project_id" uuid NOT NULL, "site_id" uuid NOT NULL, "synced_hash" character(32) NOT NULL, "synced_at" TIMESTAMP WITH TIME ZONE NOT NULL, "snapshot" jsonb NOT NULL, CONSTRAINT "PK_022e62539a56bbfa579ba77ad27" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_pmo_site_links_site" ON "pmo_site_links" ("site_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_pmo_site_links" ON "pmo_site_links" ("pmo_site_id", "project_id") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" ADD CONSTRAINT "FK_c5e7a6912ab41dd41fc3ae356b0" FOREIGN KEY ("last_import_id") REFERENCES "pmo_imports"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_site_links" ADD CONSTRAINT "FK_b6454c185b33825ca5edb2c0d71" FOREIGN KEY ("pmo_site_id") REFERENCES "pmo_sites"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_site_links" ADD CONSTRAINT "FK_9895c58bf778f77dae4bb66dd59" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_site_links" ADD CONSTRAINT "FK_11cc6142768fba8867fa52fa4d0" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "pmo_site_links" DROP CONSTRAINT "FK_11cc6142768fba8867fa52fa4d0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_site_links" DROP CONSTRAINT "FK_9895c58bf778f77dae4bb66dd59"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_site_links" DROP CONSTRAINT "FK_b6454c185b33825ca5edb2c0d71"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pmo_sites" DROP CONSTRAINT "FK_c5e7a6912ab41dd41fc3ae356b0"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_pmo_site_links"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_pmo_site_links_site"`);
    await queryRunner.query(`DROP TABLE "pmo_site_links"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_pmo_sites_pmts"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_pmo_sites_meta"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_pmo_sites_stage"`);
    await queryRunner.query(`DROP TABLE "pmo_sites"`);
    await queryRunner.query(`DROP TABLE "pmo_imports"`);
  }
}
