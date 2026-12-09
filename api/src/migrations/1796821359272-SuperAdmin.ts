import { MigrationInterface, QueryRunner } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';

/** The ADMIN who becomes the first superadmin (owner's decision, I103). */
const FIRST_SUPER_ADMIN_EMAIL = 'itamar.asr19@gmail.com';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export class SuperAdmin1796821359272 implements MigrationInterface {
  name = 'SuperAdmin1796821359272';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "is_super_admin" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "CHK_users_super_admin" CHECK (NOT is_super_admin OR role = 'ADMIN')`,
    );
    // The non-deleted ADMIN account with this e-mail, if any. Its sessions end so the next login
    // brings the new menu.
    await queryRunner.query(
      `UPDATE "users" SET "is_super_admin" = true, "token_version" = "token_version" + 1
        WHERE lower("email") = $1 AND "role" = 'ADMIN' AND "deleted_at" IS NULL`,
      [FIRST_SUPER_ADMIN_EMAIL],
    );

    // Only a superadmin makes another one: a server database with admins but no active superadmin
    // would lose the AI management and the creation of projects for good, so the deploy stops
    // here instead. A database with no admin yet gets its superadmin from `seed:admin`; local
    // databases (development, CI) are left alone.
    const [{ admins, supers }]: { admins: number; supers: number }[] = await queryRunner.query(
      `SELECT count(*) FILTER (WHERE "role" = 'ADMIN' AND "active")::int AS admins,
              count(*) FILTER (WHERE "is_super_admin" AND "active")::int AS supers
         FROM "users" WHERE "deleted_at" IS NULL`,
    );
    const options = queryRunner.connection.options as PostgresConnectionOptions;
    const host = options.url ? new URL(options.url).hostname : (options.host ?? 'localhost');
    if (admins > 0 && supers === 0 && !LOCAL_HOSTS.has(host))
      throw new Error(
        `No active ADMIN with the e-mail ${FIRST_SUPER_ADMIN_EMAIL}: the system would have no superadmin. ` +
          'Fix the e-mail in this migration (or reactivate that account) and deploy again.',
      );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "CHK_users_super_admin"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "is_super_admin"`);
  }
}
