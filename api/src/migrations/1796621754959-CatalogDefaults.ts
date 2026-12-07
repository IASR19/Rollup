import { MigrationInterface, QueryRunner } from 'typeorm';

/** Reference data every environment needs: scopes, deliverable types, national holidays and settings. */
const SCOPES = ['Site novo', 'Expansão', 'Capacidade', 'Swap', 'Modernização'];

const DELIVERABLE_TYPES: [string, string][] = [
  ['TSSR', 'TSSR'],
  ['PRE-SOLUCAO', 'Pré-Solução'],
  ['PPI', 'PPI'],
  ['PDI', 'PDI'],
];

const HOLIDAYS: [string, string][] = [
  ['2026-01-01', 'Confraternização Universal'],
  ['2026-04-03', 'Sexta-feira Santa'],
  ['2026-04-21', 'Tiradentes'],
  ['2026-05-01', 'Dia do Trabalho'],
  ['2026-09-07', 'Independência do Brasil'],
  ['2026-10-12', 'Nossa Senhora Aparecida'],
  ['2026-11-02', 'Finados'],
  ['2026-11-15', 'Proclamação da República'],
  ['2026-11-20', 'Dia Nacional de Zumbi e da Consciência Negra'],
  ['2026-12-25', 'Natal'],
  ['2027-01-01', 'Confraternização Universal'],
  ['2027-03-26', 'Sexta-feira Santa'],
  ['2027-04-21', 'Tiradentes'],
  ['2027-05-01', 'Dia do Trabalho'],
  ['2027-09-07', 'Independência do Brasil'],
  ['2027-10-12', 'Nossa Senhora Aparecida'],
  ['2027-11-02', 'Finados'],
  ['2027-11-15', 'Proclamação da República'],
  ['2027-11-20', 'Dia Nacional de Zumbi e da Consciência Negra'],
  ['2027-12-25', 'Natal'],
  ['2028-01-01', 'Confraternização Universal'],
  ['2028-04-14', 'Sexta-feira Santa'],
  ['2028-04-21', 'Tiradentes'],
  ['2028-05-01', 'Dia do Trabalho'],
  ['2028-09-07', 'Independência do Brasil'],
  ['2028-10-12', 'Nossa Senhora Aparecida'],
  ['2028-11-02', 'Finados'],
  ['2028-11-15', 'Proclamação da República'],
  ['2028-11-20', 'Dia Nacional de Zumbi e da Consciência Negra'],
  ['2028-12-25', 'Natal'],
];

export class CatalogDefaults1796621754959 implements MigrationInterface {
  name = 'CatalogDefaults1796621754959';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const name of SCOPES)
      await queryRunner.query(`INSERT INTO "scopes" ("name") VALUES ($1) ON CONFLICT DO NOTHING`, [
        name,
      ]);
    for (const [code, name] of DELIVERABLE_TYPES)
      await queryRunner.query(
        `INSERT INTO "deliverable_types" ("code", "name") VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [code, name],
      );
    for (const [date, name] of HOLIDAYS)
      await queryRunner.query(
        `INSERT INTO "holidays" ("date", "name") VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [date, name],
      );
    await queryRunner.query(`INSERT INTO "app_settings" ("id") VALUES (1) ON CONFLICT DO NOTHING`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "app_settings" WHERE "id" = 1`);
    await queryRunner.query(`DELETE FROM "holidays" WHERE "date" = ANY($1)`, [
      HOLIDAYS.map((h) => h[0]),
    ]);
    await queryRunner.query(`DELETE FROM "deliverable_types" WHERE "code" = ANY($1)`, [
      DELIVERABLE_TYPES.map((t) => t[0]),
    ]);
    await queryRunner.query(`DELETE FROM "scopes" WHERE "name" = ANY($1)`, [SCOPES]);
  }
}
