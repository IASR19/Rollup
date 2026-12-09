/**
 * E2E harness.
 *
 * Runs against the local development database but inside an isolated schema `e2e`, recreated at
 * the start of every test file. The `public` schema (development data) is never touched.
 *
 * The schema is built with TypeORM `synchronize` instead of the migrations: generated migrations
 * reference enum types as "public"."<enum>", which would collide with the development schema.
 * Entities declare every index/check/FK, and CI separately runs `migration:generate --check` to
 * guarantee the migrations create the same schema.
 */
process.env.DATABASE_SCHEMA = 'e2e';
process.env.DATABASE_POOL_MAX = '10';
process.env.NODE_ENV = 'test';
process.env.SWAGGER_ENABLED = 'false';
process.env.MAIL_DRIVER = 'log';
process.env.CRON_SECRET = 'e2e-cron-secret-value';
process.env.STORAGE_DRIVER = 'local';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import * as dotenv from 'dotenv';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { DataSource } from 'typeorm';

dotenv.config({ path: join(__dirname, '..', '.env') });
// Files uploaded by the tests go to a temp folder, never to the dev storage.
process.env.LOCAL_STORAGE_DIR = join(tmpdir(), 'rollup-e2e-storage');

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { UserRole } from '../src/common/types/cls-user';
import { createBaseDbOptions } from '../src/config/database.config';
import { CatalogDefaults1796621754959 } from '../src/migrations/1796621754959-CatalogDefaults';
import { Partner } from '../src/modules/partners/entities/partner.entity';
import { User } from '../src/modules/users/entities/user.entity';
import { UsersService } from '../src/modules/users/users.service';

export const ADMIN = { name: 'Admin E2E', email: 'admin@e2e.test', password: 'Admin12345' };
export const CRON_SECRET = process.env.CRON_SECRET;

export interface Session {
  token: string;
  csrf: string;
  cookie: string;
}

export interface TestContext {
  app: INestApplication;
  ds: DataSource;
  admin: Session;
}

async function resetSchema() {
  const base = createBaseDbOptions((key) => process.env[key]);
  const raw = new DataSource({ ...base, schema: undefined, entities: [], migrations: [] } as any);
  await raw.initialize();
  await raw.query('DROP SCHEMA IF EXISTS e2e CASCADE');
  await raw.query('CREATE SCHEMA e2e');
  await raw.destroy();
  const sync = new DataSource({ ...base, synchronize: true });
  await sync.initialize();
  // Reference data (scopes, deliverable types, holidays, settings) comes from a data migration.
  const runner = sync.createQueryRunner();
  await new CatalogDefaults1796621754959().up(runner);
  // The AiAdmin migration (not run here) makes the two original documents analysed by the AI.
  await runner.query(
    `UPDATE deliverable_types SET ai_review_capable = true, ai_file_extensions = '{xlsm,xlsx}',
            ai_report_sheets = '{Capa,SetUp,Energia,GABINETE*,"Tabela de Carregamento","DIAGRAMA DE RF E BBU*"}',
            ai_document_description = 'Planilha de pré-solução do site.'
      WHERE code = 'PRE-SOLUCAO'`,
  );
  await runner.query(
    `UPDATE deliverable_types SET ai_review_capable = true, ai_file_extensions = '{pdf}',
            ai_document_description = 'PPI do site em PDF.'
      WHERE code = 'PPI'`,
  );
  await runner.release();
  await sync.destroy();
}

export async function setupApp(): Promise<TestContext> {
  await resetSchema();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: ['error'] });
  configureApp(app);
  await app.init();
  const ds = app.get(DataSource);
  const adminUser = await createUserWithPassword(
    app,
    { name: ADMIN.name, email: ADMIN.email, role: UserRole.ADMIN },
    ADMIN.password,
  );
  // The main test admin is the superadmin (creates projects, manages the AI); other admins come
  // from userSession(ctx, UserRole.ADMIN).
  await ds.getRepository(User).update(adminUser.id, { superAdmin: true });
  const admin = await login(app, ADMIN.email, ADMIN.password);
  return { app, ds, admin };
}

/** Creates a user through the service (as the admin would) and sets a known password directly. */
export async function createUserWithPassword(
  app: INestApplication,
  data: { name: string; email: string; role: UserRole; partnerId?: string | null },
  password: string,
) {
  const { user } = await app.get(UsersService).create(data);
  // Low cost factor: tests only.
  await app
    .get(DataSource)
    .getRepository(User)
    .update(user.id, { passwordHash: await bcrypt.hash(password, 4) });
  return user;
}

export const TEST_PASSWORD = 'Senha12345';

export async function createPartner(
  ctx: TestContext,
  name = `Parceiro ${randomUUID().slice(0, 6)}`,
) {
  // Executor without a login yet: tests attach one with userSession(ctx, PARTNER, id).
  const repo = ctx.app.get(DataSource).getRepository(Partner);
  return repo.save(repo.create({ name, active: true }));
}

/** A logged-in user of the given role (PARTNER users need a partnerId). */
export async function userSession(
  ctx: TestContext,
  role: UserRole,
  partnerId: string | null = null,
) {
  const email = `${role.toLowerCase()}-${randomUUID().slice(0, 8)}@e2e.test`;
  const user = await createUserWithPassword(
    ctx.app,
    { name: `Usuário ${role}`, email, role, partnerId },
    TEST_PASSWORD,
  );
  return { id: user.id, email, session: await login(ctx.app, email, TEST_PASSWORD) };
}

function randomIp() {
  const octet = () => Math.floor(Math.random() * 250);
  return `10.${octet()}.${octet()}.${octet() + 1}`;
}

/** supertest agent with a random client IP (the throttler keys on req.ip behind `trust proxy`). */
export function http(app: INestApplication, session?: Session) {
  const server = app.getHttpServer();
  const decorate = (req: request.Test) => {
    req.set('X-Forwarded-For', randomIp());
    if (session) {
      req.set('Authorization', `Bearer ${session.token}`);
      req.set('Cookie', session.cookie);
      req.set('x-csrf-token', session.csrf);
    }
    return req;
  };
  return {
    get: (url: string) => decorate(request(server).get(`/api${url}`)),
    post: (url: string) => decorate(request(server).post(`/api${url}`)),
    patch: (url: string) => decorate(request(server).patch(`/api${url}`)),
    put: (url: string) => decorate(request(server).put(`/api${url}`)),
    delete: (url: string) => decorate(request(server).delete(`/api${url}`)),
  };
}

export async function login(
  app: INestApplication,
  email: string,
  password: string,
): Promise<Session> {
  const res = await http(app).post('/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const pairs = cookies.map((c) => c.split(';')[0]);
  const csrf = pairs.find((p) => p.startsWith('rollup_csrf='))!.slice('rollup_csrf='.length);
  return { token: res.body.accessToken, csrf, cookie: pairs.join('; ') };
}

/** Collects every key name of a JSON value, recursively (to assert sensitive fields never leak). */
export function allKeys(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      allKeys(v, out);
    }
  }
  return out;
}

/** A project with the default pipeline (Pré-Solução → PPI), created through the API. */
export async function createProject(ctx: TestContext, overrides: Record<string, unknown> = {}) {
  const res = await http(ctx.app, ctx.admin)
    .post('/projects')
    .send({
      name: `Projeto ${randomUUID().slice(0, 6)}`,
      nickname: `Apelido ${randomUUID().slice(0, 6)}`,
      clientName: 'Cliente Fictício',
      dependencyTrigger: 'INTERNAL_APPROVAL',
      ...overrides,
    });
  if (res.status !== 201)
    throw new Error(`project failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as {
    id: string;
    name: string;
    pipeline: { id: string; code: string; name: string; deliverableTypeId: string }[];
  };
}

export async function teardown(ctx: TestContext | undefined) {
  if (ctx) await ctx.app.close();
}

/** Single-part upload through the multipart flow (local storage driver). Returns the complete response. */
export async function uploadSmall(
  ctx: TestContext,
  session: Session,
  target: Record<string, string>,
  fileName: string,
  content: Buffer,
) {
  const start = await http(ctx.app, session)
    .post('/files/uploads')
    .send({ ...target, fileName, size: content.length, contentType: 'application/pdf' });
  if (start.status !== 201) return start;
  const fileId = start.body.fileId as string;
  const urls = await http(ctx.app, session)
    .post(`/files/${fileId}/parts`)
    .send({ partNumbers: [1] });
  const put = await http(ctx.app)
    .put((urls.body.parts[0].url as string).replace(/^\/api/, ''))
    .set('Content-Type', 'application/octet-stream')
    .send(content);
  return http(ctx.app, session)
    .post(`/files/${fileId}/complete`)
    .send({ parts: [{ partNumber: 1, etag: put.headers.etag }] });
}
