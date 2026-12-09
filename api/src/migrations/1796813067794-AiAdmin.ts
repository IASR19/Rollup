import { MigrationInterface, QueryRunner } from 'typeorm';

export class AiAdmin1796813067794 implements MigrationInterface {
  name = 'AiAdmin1796813067794';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "ai_finding_topics" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "name" character varying(80) NOT NULL, "normalized_name" character varying(80) NOT NULL, CONSTRAINT "PK_a8fbbbfbad92cbf43a18a294cf9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ai_finding_topics_normalized" ON "ai_finding_topics" ("normalized_name") `,
    );
    await queryRunner.query(
      `CREATE TABLE "ai_usage_entries" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "created_by" uuid, "ai_review_id" uuid NOT NULL, "model" character varying(60) NOT NULL, "input_tokens" integer NOT NULL DEFAULT '0', "cache_write_tokens" integer NOT NULL DEFAULT '0', "cache_read_tokens" integer NOT NULL DEFAULT '0', "output_tokens" integer NOT NULL DEFAULT '0', "cost_micro_usd" bigint NOT NULL, "price_estimated" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_931e90bf17924a6585d57c81c20" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_usage_entries_created" ON "ai_usage_entries" ("created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_usage_entries_review" ON "ai_usage_entries" ("ai_review_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "ai_credit_topups" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, "created_by" uuid, "updated_by" uuid, "topup_date" date NOT NULL, "amount_micro_usd" bigint NOT NULL, "note" character varying(200), "deleted_reason" text, CONSTRAINT "CHK_ai_credit_topups_amount" CHECK (amount_micro_usd > 0), CONSTRAINT "PK_ef7b9e71839c92f406bb5f01843" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`ALTER TABLE "projects" DROP COLUMN "ai_report_sheets"`);
    await queryRunner.query(
      `ALTER TABLE "deliverable_types" ADD "ai_review_capable" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "deliverable_types" ADD "ai_file_extensions" text array NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "deliverable_types" ADD "ai_report_sheets" text array NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(`ALTER TABLE "deliverable_types" ADD "ai_document_description" text`);
    await queryRunner.query(
      `ALTER TABLE "app_settings" ADD "ai_model" character varying(60) NOT NULL DEFAULT 'claude-opus-5-5'`,
    );
    await queryRunner.query(
      `ALTER TABLE "app_settings" ADD "ai_prices" jsonb NOT NULL DEFAULT '{"claude-opus-5-5":{"inputMicroUsd":4000000,"cacheWriteMicroUsd":5000000,"cacheReadMicroUsd":200000,"outputMicroUsd":20000000},"claude-sonnet-5-5":{"inputMicroUsd":2000000,"cacheWriteMicroUsd":2500000,"cacheReadMicroUsd":100000,"outputMicroUsd":10000000}}'::jsonb`,
    );
    await queryRunner.query(`ALTER TABLE "app_settings" ADD "usd_brl_rate" numeric(10,4)`);
    await queryRunner.query(
      `ALTER TABLE "app_settings" ADD "ai_ranking_min_docs" integer NOT NULL DEFAULT '3'`,
    );
    await queryRunner.query(`ALTER TABLE "ai_reviews" ADD "partner_id" uuid`);
    await queryRunner.query(`ALTER TABLE "ai_reviews" ADD "company_id" uuid`);
    await queryRunner.query(`ALTER TABLE "ai_review_findings" ADD "topic_id" uuid`);
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_reviews_company" ON "ai_reviews" ("company_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_reviews_partner" ON "ai_reviews" ("partner_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ai_review_findings_topic" ON "ai_review_findings" ("topic_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "deliverable_types" ADD CONSTRAINT "CHK_deliverable_types_ai_ext" CHECK (ai_file_extensions <@ ARRAY['pdf','xlsx','xlsm']::text[])`,
    );
    await queryRunner.query(
      `ALTER TABLE "deliverable_types" ADD CONSTRAINT "CHK_deliverable_types_ai" CHECK (NOT ai_review_capable OR (cardinality(ai_file_extensions) > 0 AND length(btrim(coalesce(ai_document_description, ''))) > 0))`,
    );
    await queryRunner.query(
      `ALTER TABLE "app_settings" ADD CONSTRAINT "CHK_app_settings_ranking_min" CHECK (ai_ranking_min_docs BETWEEN 1 AND 50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" ADD CONSTRAINT "FK_838c2dc3695eb12fb6fe78ddd7b" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" ADD CONSTRAINT "FK_cc42628ae9d4da1499a56c6ad0c" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_review_findings" ADD CONSTRAINT "FK_c2243cf8552eadb53bdc480c962" FOREIGN KEY ("topic_id") REFERENCES "ai_finding_topics"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" ADD CONSTRAINT "FK_0ddd88aaf5a2d2d6a6bf7b09a26" FOREIGN KEY ("ai_review_id") REFERENCES "ai_reviews"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    // Backfill 1: Pré-Solução is AI-capable (spreadsheet report).
    await queryRunner.query(
      `UPDATE "deliverable_types" SET "ai_review_capable" = true, "ai_file_extensions" = '{xlsm,xlsx}',
                    "ai_report_sheets" = '{Capa,SetUp,Energia,GABINETE*,"Tabela de Carregamento","DIAGRAMA DE RF E BBU*"}',
                    "ai_document_description" = $d$relatório feito no Excel e convertido em PDF só com as abas do relatório (Capa, SetUp, Energia, GABINETE…, Tabela de Carregamento, DIAGRAMA DE RF E BBU…). Cada aba vira uma ou mais páginas; identifique a aba pelo título ou cabeçalho da página. A conversão é automática (LibreOffice): formas do diagrama podem sair levemente deslocadas, textos podem ficar cortados na borda da célula e quebras de página podem cair no meio de uma tabela. Não aponte esses efeitos de conversão; aponte só o conteúdo.$d$
              WHERE "code" = 'PRE-SOLUCAO'`,
    );
    // Backfill 2: PPI is AI-capable (CAD drawings in PDF).
    await queryRunner.query(
      `UPDATE "deliverable_types" SET "ai_review_capable" = true, "ai_file_extensions" = '{pdf}',
                    "ai_document_description" = $d$desenhos de CAD em PDF, com pouco texto selecionável. Leia as páginas como imagem: vistas, cotas, legendas, carimbo e notas.$d$
              WHERE "code" = 'PPI'`,
    );
    // Backfill 3: executor and company of the activity, for the rankings.
    await queryRunner.query(
      `UPDATE "ai_reviews" ar SET "partner_id" = a."partner_id", "company_id" = p."company_id"
               FROM "activities" a LEFT JOIN "partners" p ON p."id" = a."partner_id"
              WHERE a."id" = ar."activity_id"`,
    );
    // Backfill 4: one ledger entry per finished review that recorded tokens. Prices come from
    // app_settings (row may not exist in a fresh DB: then the defaults); a model without a
    // price is billed at Opus 5.5 and flagged as estimated.
    await queryRunner.query(
      `WITH cfg AS (
               SELECT coalesce(
                 (SELECT "ai_prices" FROM "app_settings" WHERE "id" = 1),
                 '{"claude-opus-5-5":{"inputMicroUsd":4000000,"cacheWriteMicroUsd":5000000,"cacheReadMicroUsd":200000,"outputMicroUsd":20000000},"claude-sonnet-5-5":{"inputMicroUsd":2000000,"cacheWriteMicroUsd":2500000,"cacheReadMicroUsd":100000,"outputMicroUsd":10000000}}'::jsonb
               ) AS prices
             ), rev AS (
               SELECT ar."id", coalesce(ar."finished_at", ar."updated_at") AS at,
                      coalesce(ar."model", 'claude-opus-5-5') AS model,
                      ar."input_tokens" AS in_tok, coalesce(ar."output_tokens", 0) AS out_tok,
                      cfg.prices
                 FROM "ai_reviews" ar CROSS JOIN cfg
                WHERE ar."status" = 'DONE' AND ar."input_tokens" IS NOT NULL
             )
             INSERT INTO "ai_usage_entries"
               ("ai_review_id", "created_at", "model", "input_tokens", "cache_write_tokens",
                "cache_read_tokens", "output_tokens", "cost_micro_usd", "price_estimated")
             SELECT rev."id", rev.at, rev.model, rev.in_tok, 0, 0, rev.out_tok,
                    round((rev.in_tok::numeric * (coalesce(rev.prices -> rev.model, rev.prices -> 'claude-opus-5-5') ->> 'inputMicroUsd')::numeric
                         + rev.out_tok::numeric * (coalesce(rev.prices -> rev.model, rev.prices -> 'claude-opus-5-5') ->> 'outputMicroUsd')::numeric) / 1000000),
                    (rev.prices -> rev.model) IS NULL
               FROM rev`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Undo backfills (reverse order); the ledger table and new columns are dropped below.
    await queryRunner.query(`DELETE FROM "ai_usage_entries"`);
    await queryRunner.query(`UPDATE "ai_reviews" SET "partner_id" = NULL, "company_id" = NULL`);
    await queryRunner.query(
      `UPDATE "deliverable_types" SET "ai_review_capable" = false, "ai_file_extensions" = '{}',
                    "ai_report_sheets" = '{}', "ai_document_description" = NULL
              WHERE "code" IN ('PPI', 'PRE-SOLUCAO')`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_usage_entries" DROP CONSTRAINT "FK_0ddd88aaf5a2d2d6a6bf7b09a26"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_review_findings" DROP CONSTRAINT "FK_c2243cf8552eadb53bdc480c962"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" DROP CONSTRAINT "FK_cc42628ae9d4da1499a56c6ad0c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ai_reviews" DROP CONSTRAINT "FK_838c2dc3695eb12fb6fe78ddd7b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "app_settings" DROP CONSTRAINT "CHK_app_settings_ranking_min"`,
    );
    await queryRunner.query(
      `ALTER TABLE "deliverable_types" DROP CONSTRAINT "CHK_deliverable_types_ai"`,
    );
    await queryRunner.query(
      `ALTER TABLE "deliverable_types" DROP CONSTRAINT "CHK_deliverable_types_ai_ext"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_ai_review_findings_topic"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ai_reviews_partner"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ai_reviews_company"`);
    await queryRunner.query(`ALTER TABLE "ai_review_findings" DROP COLUMN "topic_id"`);
    await queryRunner.query(`ALTER TABLE "ai_reviews" DROP COLUMN "company_id"`);
    await queryRunner.query(`ALTER TABLE "ai_reviews" DROP COLUMN "partner_id"`);
    await queryRunner.query(`ALTER TABLE "app_settings" DROP COLUMN "ai_ranking_min_docs"`);
    await queryRunner.query(`ALTER TABLE "app_settings" DROP COLUMN "usd_brl_rate"`);
    await queryRunner.query(`ALTER TABLE "app_settings" DROP COLUMN "ai_prices"`);
    await queryRunner.query(`ALTER TABLE "app_settings" DROP COLUMN "ai_model"`);
    await queryRunner.query(
      `ALTER TABLE "deliverable_types" DROP COLUMN "ai_document_description"`,
    );
    await queryRunner.query(`ALTER TABLE "deliverable_types" DROP COLUMN "ai_report_sheets"`);
    await queryRunner.query(`ALTER TABLE "deliverable_types" DROP COLUMN "ai_file_extensions"`);
    await queryRunner.query(`ALTER TABLE "deliverable_types" DROP COLUMN "ai_review_capable"`);
    await queryRunner.query(
      `ALTER TABLE "projects" ADD "ai_report_sheets" text array NOT NULL DEFAULT '{Capa,SetUp,Energia,GABINETE*,"Tabela de Carregamento","DIAGRAMA DE RF E BBU*"}'`,
    );
    await queryRunner.query(`DROP TABLE "ai_credit_topups"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ai_usage_entries_review"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ai_usage_entries_created"`);
    await queryRunner.query(`DROP TABLE "ai_usage_entries"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_ai_finding_topics_normalized"`);
    await queryRunner.query(`DROP TABLE "ai_finding_topics"`);
  }
}
