import { join } from 'path';
import { DataSourceOptions } from 'typeorm';

type EnvGetter = (key: string) => string | undefined;

/**
 * Base Postgres options shared by the Nest app, the TypeORM CLI and the e2e tests.
 * Production (Railway) uses DATABASE_URL; local development uses the discrete variables.
 */
export function createBaseDbOptions(get: EnvGetter): DataSourceOptions {
  const url = get('DATABASE_URL');
  // `||` on purpose: CI sets missing secrets to '' and an empty value must fall back too.
  const ssl = (get('DATABASE_SSL') || (url ? 'true' : 'false')) === 'true';
  const schema = get('DATABASE_SCHEMA') || undefined;

  return {
    type: 'postgres',
    ...(url
      ? { url }
      : {
          host: get('DATABASE_HOST') ?? 'localhost',
          port: Number(get('DATABASE_PORT') ?? 5432),
          username: get('DATABASE_USER'),
          password: get('DATABASE_PASSWORD'),
          database: get('DATABASE_NAME'),
        }),
    schema,
    ssl: ssl ? { rejectUnauthorized: false } : false,
    // Serverless: keep the pool small; each function instance holds its own pool.
    // Raw SQL queries use unqualified table names, so the search_path follows the schema override.
    extra: {
      max: Number(get('DATABASE_POOL_MAX') ?? 5),
      idleTimeoutMillis: 10_000,
      ...(schema ? { options: `-c search_path=${schema},public` } : {}),
    },
    synchronize: false,
    migrationsRun: false,
    migrationsTableName: 'typeorm_migrations',
    entities: [join(__dirname, '..', '**', '*.{entity,entities}.{ts,js}')],
    migrations: [join(__dirname, '..', 'migrations', '*.{ts,js}')],
    logging: get('DATABASE_LOGGING') === 'true' ? ['query', 'error'] : ['error'],
  };
}
