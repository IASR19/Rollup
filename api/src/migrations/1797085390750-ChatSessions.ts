import { MigrationInterface, QueryRunner } from 'typeorm';

export class ChatSessions1797085390750 implements MigrationInterface {
  name = 'ChatSessions1797085390750';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_chat_conversations_user_project"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_chat_conversations_user_project" ON "chat_conversations" ("user_id", "project_id", "created_at") WHERE deleted_at IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_chat_conversations_user_project"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_chat_conversations_user_project" ON "chat_conversations" ("project_id", "user_id") WHERE (deleted_at IS NULL)`,
    );
  }
}
