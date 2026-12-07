import { MigrationInterface, QueryRunner } from 'typeorm';

export class DemandAndPipeline1796621754958 implements MigrationInterface {
  name = 'DemandAndPipeline1796621754958';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "scopes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "name" character varying(80) NOT NULL, "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_fb1f703d1ac574fe4551a354977" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_scopes_name" ON "scopes" ("name") `);
    await queryRunner.query(
      `CREATE TABLE "deliverable_types" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "code" character varying(20) NOT NULL, "name" character varying(80) NOT NULL, "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_31517caf94a96c27553ab0eef00" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_deliverable_types_code" ON "deliverable_types" ("code") `,
    );
    await queryRunner.query(
      `CREATE TABLE "holidays" ("date" date NOT NULL, "name" character varying(80) NOT NULL, CONSTRAINT "PK_40dfddee0c0d7125c767d8962b1" PRIMARY KEY ("date"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "app_settings" ("id" integer NOT NULL DEFAULT '1', "allowed_extensions" text array NOT NULL DEFAULT '{xlsx,xlsm,pdf,dwg,zip,jpg,jpeg,png}', "deadline_warning_days" integer NOT NULL DEFAULT '2', "daily_digest_enabled" boolean NOT NULL DEFAULT true, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_app_settings_warning_days" CHECK (deadline_warning_days BETWEEN 0 AND 30), CONSTRAINT "CHK_app_settings_singleton" CHECK (id = 1), CONSTRAINT "PK_4800b266ba790931744b3e53a74" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_dependency_trigger" AS ENUM('INTERNAL_APPROVAL', 'CLIENT_APPROVAL')`,
    );
    await queryRunner.query(
      `CREATE TABLE "projects" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "name" character varying(120) NOT NULL, "nickname" character varying(80) NOT NULL, "client_name" character varying(120) NOT NULL, "vendor_name" character varying(120), "start_date" date, "end_date" date, "confidential" boolean NOT NULL DEFAULT false, "active" boolean NOT NULL DEFAULT true, "dependency_trigger" "public"."project_dependency_trigger" NOT NULL DEFAULT 'INTERNAL_APPROVAL', "notes" text, CONSTRAINT "PK_6271df0a7aed1d6c0691ce6ac50" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_projects_active" ON "projects" ("active") `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_projects_name" ON "projects" ("name") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "project_deliverables" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "deliverable_type_id" uuid NOT NULL, "position" integer NOT NULL, "sla_business_days" integer NOT NULL DEFAULT '5', CONSTRAINT "CHK_project_deliverables_position" CHECK (position >= 0), CONSTRAINT "CHK_project_deliverables_sla" CHECK (sla_business_days BETWEEN 1 AND 365), CONSTRAINT "PK_ec7708285d7c996541be8e3efa6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_project_deliverables_type" ON "project_deliverables" ("project_id", "deliverable_type_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "targets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "month" character(7) NOT NULL, CONSTRAINT "CHK_targets_month" CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'), CONSTRAINT "PK_87084f49e9de9dd6a3e83906584" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_targets_month" ON "targets" ("project_id", "month") `,
    );
    await queryRunner.query(
      `CREATE TABLE "rejection_categories" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "name" character varying(80) NOT NULL, "position" integer NOT NULL DEFAULT '0', "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_e95ab5c04298009d10bb70762f5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_rejection_categories_name" ON "rejection_categories" ("project_id", "name") `,
    );
    await queryRunner.query(
      `CREATE TABLE "checklist_items" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "deliverable_type_id" uuid NOT NULL, "label" character varying(240) NOT NULL, "position" integer NOT NULL DEFAULT '0', "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_bae00945a1d4789bd648e583e29" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_checklist_items_project_type" ON "checklist_items" ("project_id", "deliverable_type_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."site_structure_type" AS ENUM('GREENFIELD', 'ROOFTOP')`,
    );
    await queryRunner.query(
      `CREATE TABLE "sites" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "client_code" character varying(60) NOT NULL, "site_code" character varying(40) NOT NULL, "name" character varying(160), "uf" character(2) NOT NULL, "city" character varying(120), "region" character varying(80), "structure_type" "public"."site_structure_type", "tower_owner" character varying(120), "latitude" numeric(9,6), "longitude" numeric(9,6), "scope_id" uuid, "scope_detail" text, "target_id" uuid, "demand_received_at" date NOT NULL DEFAULT ('now'::text)::date, "input_package_ready_at" TIMESTAMP WITH TIME ZONE, "stage" character varying(60) NOT NULL DEFAULT 'DEMAND', "notes" text, CONSTRAINT "PK_4f5eccb1dfde10c9170502595a7" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sites_project_stage" ON "sites" ("project_id", "stage") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sites_project_region" ON "sites" ("project_id", "region") `,
    );
    await queryRunner.query(`CREATE INDEX "IDX_sites_project_uf" ON "sites" ("project_id", "uf") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_sites_project_scope" ON "sites" ("project_id", "scope_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sites_project_target" ON "sites" ("project_id", "target_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sites_client_code" ON "sites" ("project_id", "client_code") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_state" AS ENUM('BLOCKED', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_rework_source" AS ENUM('INTERNAL', 'CLIENT')`,
    );
    await queryRunner.query(
      `CREATE TABLE "activities" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "project_id" uuid NOT NULL, "site_id" uuid NOT NULL, "project_deliverable_id" uuid NOT NULL, "deliverable_type_id" uuid NOT NULL, "partner_id" uuid, "state" "public"."activity_state" NOT NULL DEFAULT 'BLOCKED', "revision" integer NOT NULL DEFAULT '0', "rework_source" "public"."activity_rework_source", "planned_date" date, "replanned_date" date, "actual_date" date, "forecast_date" date, "available_at" TIMESTAMP WITH TIME ZONE, "started_at" TIMESTAMP WITH TIME ZONE, "first_delivered_at" TIMESTAMP WITH TIME ZONE, "last_delivered_at" TIMESTAMP WITH TIME ZONE, "approved_at" TIMESTAMP WITH TIME ZONE, "sent_at" TIMESTAMP WITH TIME ZONE, "client_approved_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_activities_revision" CHECK (revision >= 0), CONSTRAINT "PK_7f4004429f731ffb9c88eb486a8" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_activities_site" ON "activities" ("site_id") `);
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_project_type" ON "activities" ("project_id", "deliverable_type_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_partner_state" ON "activities" ("partner_id", "state") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activities_project_state" ON "activities" ("project_id", "state") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_activities_site_deliverable" ON "activities" ("site_id", "project_deliverable_id") WHERE deleted_at IS NULL`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_kind" AS ENUM('STATE', 'ASSIGN', 'DATES', 'FORECAST')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_from_state" AS ENUM('BLOCKED', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."activity_event_to_state" AS ENUM('BLOCKED', 'TODO', 'IN_PROGRESS', 'DELIVERED', 'IN_REVIEW', 'APPROVED', 'SENT_TO_CLIENT', 'CLIENT_APPROVED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "activity_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "activity_id" uuid NOT NULL, "project_id" uuid NOT NULL, "site_id" uuid NOT NULL, "partner_id" uuid, "kind" "public"."activity_event_kind" NOT NULL, "from_state" "public"."activity_event_from_state", "to_state" "public"."activity_event_to_state", "revision" integer NOT NULL, "action" character varying(30), "reason" text, "rejection_category_id" uuid, "data" jsonb, CONSTRAINT "PK_f8e8d9dbf64f93f58ae52b4a9e4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activity_events_site" ON "activity_events" ("site_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activity_events_project_to" ON "activity_events" ("project_id", "to_state", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_activity_events_activity" ON "activity_events" ("activity_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" ADD CONSTRAINT "FK_68400d161562924e53db2f63bc9" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" ADD CONSTRAINT "FK_00ecf733cc8f568eac847362d5a" FOREIGN KEY ("deliverable_type_id") REFERENCES "deliverable_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "targets" ADD CONSTRAINT "FK_3da45fee68759c5c2de8f365a8d" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "rejection_categories" ADD CONSTRAINT "FK_24aa834b12ff67a30b7d782ccee" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "checklist_items" ADD CONSTRAINT "FK_0a685d7c98e58a4be11f62572b7" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "checklist_items" ADD CONSTRAINT "FK_fffc6753cbbc39285321cf73f5a" FOREIGN KEY ("deliverable_type_id") REFERENCES "deliverable_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sites" ADD CONSTRAINT "FK_cdf645acc906b2b656e0d0e9cd4" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sites" ADD CONSTRAINT "FK_b97c10a64981df6465422c73911" FOREIGN KEY ("scope_id") REFERENCES "scopes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sites" ADD CONSTRAINT "FK_c4c43dbbd3ef026982bb79a4763" FOREIGN KEY ("target_id") REFERENCES "targets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD CONSTRAINT "FK_7297db78eb572fa29db5aaf8158" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD CONSTRAINT "FK_eedf1982af52d00e0f860f5cb80" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD CONSTRAINT "FK_c08fde15638cb967deba823dcd9" FOREIGN KEY ("project_deliverable_id") REFERENCES "project_deliverables"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD CONSTRAINT "FK_bb992cfb327d76530f292ea06ce" FOREIGN KEY ("deliverable_type_id") REFERENCES "deliverable_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" ADD CONSTRAINT "FK_70ec0050868506766c3a374fa03" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "activity_events" ADD CONSTRAINT "FK_a816f71319488143a489e922408" FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "activity_events" DROP CONSTRAINT "FK_a816f71319488143a489e922408"`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" DROP CONSTRAINT "FK_70ec0050868506766c3a374fa03"`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" DROP CONSTRAINT "FK_bb992cfb327d76530f292ea06ce"`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" DROP CONSTRAINT "FK_c08fde15638cb967deba823dcd9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" DROP CONSTRAINT "FK_eedf1982af52d00e0f860f5cb80"`,
    );
    await queryRunner.query(
      `ALTER TABLE "activities" DROP CONSTRAINT "FK_7297db78eb572fa29db5aaf8158"`,
    );
    await queryRunner.query(`ALTER TABLE "sites" DROP CONSTRAINT "FK_c4c43dbbd3ef026982bb79a4763"`);
    await queryRunner.query(`ALTER TABLE "sites" DROP CONSTRAINT "FK_b97c10a64981df6465422c73911"`);
    await queryRunner.query(`ALTER TABLE "sites" DROP CONSTRAINT "FK_cdf645acc906b2b656e0d0e9cd4"`);
    await queryRunner.query(
      `ALTER TABLE "checklist_items" DROP CONSTRAINT "FK_fffc6753cbbc39285321cf73f5a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "checklist_items" DROP CONSTRAINT "FK_0a685d7c98e58a4be11f62572b7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rejection_categories" DROP CONSTRAINT "FK_24aa834b12ff67a30b7d782ccee"`,
    );
    await queryRunner.query(
      `ALTER TABLE "targets" DROP CONSTRAINT "FK_3da45fee68759c5c2de8f365a8d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" DROP CONSTRAINT "FK_00ecf733cc8f568eac847362d5a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" DROP CONSTRAINT "FK_68400d161562924e53db2f63bc9"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_events_activity"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_events_project_to"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activity_events_site"`);
    await queryRunner.query(`DROP TABLE "activity_events"`);
    await queryRunner.query(`DROP TYPE "public"."activity_event_to_state"`);
    await queryRunner.query(`DROP TYPE "public"."activity_event_from_state"`);
    await queryRunner.query(`DROP TYPE "public"."activity_event_kind"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_activities_site_deliverable"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_project_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_partner_state"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_project_type"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_activities_site"`);
    await queryRunner.query(`DROP TABLE "activities"`);
    await queryRunner.query(`DROP TYPE "public"."activity_rework_source"`);
    await queryRunner.query(`DROP TYPE "public"."activity_state"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_sites_client_code"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_sites_project_target"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_sites_project_scope"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_sites_project_uf"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_sites_project_region"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_sites_project_stage"`);
    await queryRunner.query(`DROP TABLE "sites"`);
    await queryRunner.query(`DROP TYPE "public"."site_structure_type"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_checklist_items_project_type"`);
    await queryRunner.query(`DROP TABLE "checklist_items"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_rejection_categories_name"`);
    await queryRunner.query(`DROP TABLE "rejection_categories"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_targets_month"`);
    await queryRunner.query(`DROP TABLE "targets"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_project_deliverables_type"`);
    await queryRunner.query(`DROP TABLE "project_deliverables"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_projects_name"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_projects_active"`);
    await queryRunner.query(`DROP TABLE "projects"`);
    await queryRunner.query(`DROP TYPE "public"."project_dependency_trigger"`);
    await queryRunner.query(`DROP TABLE "app_settings"`);
    await queryRunner.query(`DROP TABLE "holidays"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_deliverable_types_code"`);
    await queryRunner.query(`DROP TABLE "deliverable_types"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_scopes_name"`);
    await queryRunner.query(`DROP TABLE "scopes"`);
  }
}
