import 'reflect-metadata';

import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcryptjs';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';

import { AppModule } from '../app.module';
import { UserRole } from '../common/types/cls-user';
import { DeliverableType } from '../modules/catalog/entities/catalog.entities';
import { Company } from '../modules/partners/entities/company.entity';
import { PartnersService } from '../modules/partners/partners.service';
import { DependencyTrigger, Project } from '../modules/projects/entities/project.entities';
import { ProjectsService } from '../modules/projects/projects.service';
import { SiteImportService } from '../modules/sites/site-import.service';
import { SitesService } from '../modules/sites/sites.service';
import { User } from '../modules/users/entities/user.entity';
import { BCRYPT_ROUNDS, UsersService } from '../modules/users/users.service';

/**
 * DEVELOPMENT seed — FICTITIOUS demo data only (invented people and companies), never production.
 * Idempotent: each block checks whether its data already exists. Goes through the app services so
 * demo data follows the same rules as real data. Demo passwords are set directly (dev only), so the
 * accounts work without going through the access link.
 *
 * Demo credentials (development only):
 *   admin@rollup.local      / Admin12345     (Admin — superadmin: Gestão de IA e criar projeto)
 *   admin2@rollup.local     / Admin12345     (Admin sem Gestão de IA e sem criar projeto)
 *   pmo@rollup.local        / Pmo12345678    (PMO, read-only)
 *   diego@vertice.local     / Parceiro123    (Executor — empresa Vértice Projetos)
 *   lia@vertice.local       / Parceiro123    (Executor — empresa Vértice Projetos)
 *   rafael@nortesinal.local / Parceiro123    (Executor — empresa Norte Sinal Engenharia)
 *   helena@duarte.local     / Parceiro123    (Executor — PJ sem empresa)
 */
const DEMO_COMPANIES = ['Vértice Projetos', 'Norte Sinal Engenharia'];

const DEMO_STAFF = [
  { name: 'Ana Prado', email: 'admin@rollup.local', password: 'Admin12345', role: UserRole.ADMIN },
  { name: 'Caio Lima', email: 'admin2@rollup.local', password: 'Admin12345', role: UserRole.ADMIN },
  {
    name: 'Bruno Teixeira',
    email: 'pmo@rollup.local',
    password: 'Pmo12345678',
    role: UserRole.PMO,
  },
];

/** Executors: one person each; the company link is optional. */
const DEMO_EXECUTORS: { name: string; email: string; company: string | null }[] = [
  { name: 'Diego Moura', email: 'diego@vertice.local', company: 'Vértice Projetos' },
  { name: 'Lia Campos', email: 'lia@vertice.local', company: 'Vértice Projetos' },
  { name: 'Rafael Nunes', email: 'rafael@nortesinal.local', company: 'Norte Sinal Engenharia' },
  { name: 'Helena Duarte', email: 'helena@duarte.local', company: null },
];
const EXECUTOR_PASSWORD = 'Parceiro123';

/** Named slots of the input package (per project). */
const DEMO_ATTACHMENT_FIELDS = ['Projeto antigo', 'TSSR', 'Pasta de fotos', 'Planta do site'];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * The demo seed creates known passwords. Besides NODE_ENV, it only runs against a local database:
 * a .env pointing to the production database must never receive demo accounts by accident.
 */
function assertLocalDatabase() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The development seed must never run in production. Use `npm run seed:admin`.');
  }
  const url = process.env.DATABASE_URL;
  const host = url ? new URL(url).hostname : (process.env.DATABASE_HOST ?? 'localhost');
  if (!LOCAL_HOSTS.has(host) && process.env.ALLOW_DEMO_SEED !== 'yes') {
    throw new Error(
      `Refusing to seed demo data into non-local database host "${host}". Set ALLOW_DEMO_SEED=yes only for a disposable database.`,
    );
  }
}

const CITIES: [string, string, string][] = [
  ['SP', 'Campinas', 'Interior SP'],
  ['SP', 'Santos', 'Litoral SP'],
  ['SP', 'São Paulo', 'Capital SP'],
  ['RJ', 'Niterói', 'Grande Rio'],
  ['RJ', 'Petrópolis', 'Serra RJ'],
  ['MG', 'Uberlândia', 'Triângulo MG'],
  ['MG', 'Belo Horizonte', 'Capital MG'],
  ['PR', 'Londrina', 'Norte PR'],
  ['BA', 'Salvador', 'Capital BA'],
  ['PE', 'Recife', 'Capital PE'],
];

/** Deterministic pseudo-random sequence, so the demo is the same on every machine. */
function rng(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

interface DemoProject {
  name: string;
  nickname: string;
  clientName: string;
  vendorName: string | null;
  confidential: boolean;
  dependencyTrigger: DependencyTrigger;
  /** price in cents per client-approved document (0 = not set yet). */
  pipeline: { code: string; sla: number; price: number }[];
  prefix: string;
  sites: number;
  months: string[];
}

const DEMO_PROJECTS: DemoProject[] = [
  {
    name: 'Rollout Norte 2026',
    nickname: 'Projeto Aurora',
    clientName: 'Operadora Fictícia A',
    vendorName: 'Fornecedor Exemplo',
    confidential: true,
    dependencyTrigger: DependencyTrigger.INTERNAL_APPROVAL,
    pipeline: [
      { code: 'PRE-SOLUCAO', sla: 5, price: 24000 },
      { code: 'PPI', sla: 10, price: 24000 },
    ],
    prefix: 'AUR',
    sites: 120,
    months: ['11/2026', '12/2026', '01/2027', '02/2027'],
  },
  {
    name: 'Expansão Litoral',
    nickname: 'Projeto Maré',
    clientName: 'Operadora Fictícia B',
    vendorName: null,
    confidential: false,
    dependencyTrigger: DependencyTrigger.CLIENT_APPROVAL,
    pipeline: [
      { code: 'TSSR', sla: 3, price: 0 },
      { code: 'PRE-SOLUCAO', sla: 5, price: 24000 },
      { code: 'PPI', sla: 10, price: 24000 },
    ],
    prefix: 'MAR',
    sites: 60,
    months: ['12/2026', '01/2027'],
  },
];

async function seedProjects(
  app: INestApplicationContext,
  ds: DataSource,
  partnerIds: Map<string, string>,
  log: (msg: string) => void,
) {
  const projects = app.get(ProjectsService);
  const importer = app.get(SiteImportService);
  const sites = app.get(SitesService);
  const types = await ds.getRepository(DeliverableType).find();
  const typeId = new Map(types.map((t) => [t.code, t.id]));
  const scopes = ['Site novo', 'Expansão', 'Capacidade', 'Swap', 'Modernização'];
  const partners = [...partnerIds.values()];

  for (const [index, demo] of DEMO_PROJECTS.entries()) {
    const existing = await ds.getRepository(Project).findOneBy({ name: demo.name });
    if (existing) {
      // Later seed additions for projects created by an older seed.
      if (!(await projects.attachmentFields(existing.id)).length)
        await projects.setAttachmentFields(existing.id, {
          items: DEMO_ATTACHMENT_FIELDS.map((label) => ({ label })),
        });
      continue;
    }
    const project = await projects.create({
      name: demo.name,
      nickname: demo.nickname,
      clientName: demo.clientName,
      vendorName: demo.vendorName,
      confidential: demo.confidential,
      dependencyTrigger: demo.dependencyTrigger,
      startDate: '2026-09-01',
      endDate: '2027-03-31',
      pipeline: demo.pipeline.map((p) => ({
        deliverableTypeId: typeId.get(p.code)!,
        slaBusinessDays: p.sla,
        priceCents: p.price,
      })),
    });
    await projects.setAttachmentFields(project.id, {
      items: DEMO_ATTACHMENT_FIELDS.map((label) => ({ label })),
    });
    const rand = rng(42 + index);
    const rows = Array.from({ length: demo.sites }, (_, i) => {
      const [uf, city, region] = CITIES[Math.floor(rand() * CITIES.length)];
      const n = String(i + 1).padStart(4, '0');
      return {
        line: i + 2,
        clientCode: `${demo.prefix}-${n}`,
        siteCode: `${uf}${demo.prefix.slice(0, 2)}${n}`,
        name: `${city} ${['Centro', 'Norte', 'Sul', 'Leste', 'Oeste'][i % 5]} ${i + 1}`,
        uf,
        city,
        region,
        structureType: rand() > 0.6 ? 'Rooftop' : 'Greenfield',
        towerOwner: ['Torres Exemplo', 'Infra Demo', null][i % 3],
        latitude: (-10 - rand() * 15).toFixed(6),
        longitude: (-38 - rand() * 12).toFixed(6),
        scope: scopes[Math.floor(rand() * scopes.length)],
        target: demo.months[Math.floor((i / demo.sites) * demo.months.length)],
        demandReceivedAt: `2026-${String(9 + Math.floor(rand() * 3)).padStart(2, '0')}-${String(1 + Math.floor(rand() * 27)).padStart(2, '0')}`,
      };
    });
    await importer.commit({ projectId: project.id, rows }, null);
    const ids: { id: string }[] = await ds.query(
      `SELECT id FROM sites WHERE project_id = $1 ORDER BY client_code`,
      [project.id],
    );
    const siteIds = ids.map((r) => r.id);
    // Most sites have the input package ready and an executor assigned; a few stay unassigned.
    const ready = siteIds.slice(0, Math.floor(siteIds.length * 0.85));
    await sites.bulk({ projectId: project.id, siteIds: ready, action: 'PACKAGE_READY' });
    const assigned = siteIds.slice(0, Math.floor(siteIds.length * 0.9));
    const chunk = Math.ceil(assigned.length / partners.length);
    for (const [i, partnerId] of partners.entries()) {
      const part = assigned.slice(i * chunk, (i + 1) * chunk);
      if (part.length)
        await sites.bulk({
          projectId: project.id,
          siteIds: part,
          action: 'ASSIGN_PARTNER',
          partnerId,
        });
    }
    for (const [i, deliverable] of project.pipeline.entries()) {
      const plannedDate = `2026-${String(10 + i).padStart(2, '0')}-${15 + i}`;
      await sites.bulk({
        projectId: project.id,
        siteIds,
        action: 'SET_DATES',
        projectDeliverableId: deliverable.id,
        plannedDate,
      });
    }
    log(`project ${demo.name} created with ${siteIds.length} sites`);
  }
}

async function run() {
  dotenv.config();
  assertLocalDatabase();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const ds = app.get(DataSource);
  const log = (msg: string) => console.log(`[seed] ${msg}`);
  try {
    const partnersService = app.get(PartnersService);
    const users = app.get(UsersService);
    const setPassword = async (userId: string, password: string) =>
      // Dev only: known password so the demo account works without the access link.
      ds
        .getRepository(User)
        .update(userId, { passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS) });

    for (const demo of DEMO_STAFF) {
      if (await ds.getRepository(User).existsBy({ email: demo.email })) continue;
      const { user } = await users.create({ name: demo.name, email: demo.email, role: demo.role });
      await setPassword(user.id, demo.password);
      log(`user ${demo.email} created`);
    }
    // The first demo admin is the superadmin (the second stays a plain admin).
    await ds.getRepository(User).update({ email: DEMO_STAFF[0].email }, { superAdmin: true });

    const companyIds = new Map<string, string>();
    for (const name of DEMO_COMPANIES) {
      const company =
        (await ds.getRepository(Company).findOneBy({ name })) ??
        (await partnersService.createCompany({ name }));
      companyIds.set(name, company.id);
    }

    const partnerIds = new Map<string, string>();
    for (const demo of DEMO_EXECUTORS) {
      const existing = await ds.getRepository(User).findOneBy({ email: demo.email });
      if (existing?.partnerId) {
        partnerIds.set(demo.name, existing.partnerId);
        continue;
      }
      const { executor } = await partnersService.create({
        name: demo.name,
        email: demo.email,
        companyId: demo.company ? companyIds.get(demo.company) : null,
      });
      await setPassword(executor.login!.userId, EXECUTOR_PASSWORD);
      partnerIds.set(demo.name, executor.id);
      log(`executor ${demo.email} created`);
    }
    await seedProjects(app, ds, partnerIds, log);
    log('done');
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
