import { MigrationInterface, QueryRunner } from 'typeorm';

export class PipelineParallelSteps1797877469803 implements MigrationInterface {
  name = 'PipelineParallelSteps1797877469803';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" ADD "parallel_with_previous" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "project_deliverables" DROP COLUMN "parallel_with_previous"`,
    );
  }
}
