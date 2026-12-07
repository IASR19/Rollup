import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcryptjs';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';

import { AppModule } from '../app.module';
import { UserRole } from '../common/types/cls-user';
import { Partner, PartnerKind } from '../modules/partners/entities/partner.entity';
import { PartnersService } from '../modules/partners/partners.service';
import { User } from '../modules/users/entities/user.entity';
import { BCRYPT_ROUNDS, UsersService } from '../modules/users/users.service';

/**
 * DEVELOPMENT seed — FICTITIOUS demo data only (invented people and companies), never production.
 * Idempotent: each block checks whether its data already exists. Goes through the app services so
 * demo data follows the same rules as real data. Demo passwords are set directly (dev only), so the
 * accounts work without going through the access link.
 *
 * Demo credentials (development only):
 *   admin@rollup.local      / Admin12345     (Admin)
 *   pmo@rollup.local        / Pmo12345678    (PMO, read-only)
 *   diego@vertice.local     / Parceiro123    (Parceiro — Vértice Projetos)
 *   lia@vertice.local       / Parceiro123    (Parceiro — Vértice Projetos)
 *   rafael@nortesinal.local / Parceiro123    (Parceiro — Norte Sinal Engenharia)
 *   helena@duarte.local     / Parceiro123    (Parceiro — Helena Duarte, PJ)
 */
const DEMO_PARTNERS = [
  { name: 'Vértice Projetos', kind: PartnerKind.COMPANY, contactEmail: 'contato@vertice.local' },
  {
    name: 'Norte Sinal Engenharia',
    kind: PartnerKind.COMPANY,
    contactEmail: 'contato@nortesinal.local',
  },
  { name: 'Helena Duarte (PJ)', kind: PartnerKind.INDIVIDUAL, contactEmail: 'helena@duarte.local' },
];

const DEMO_USERS: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  partner?: string;
}[] = [
  { name: 'Ana Prado', email: 'admin@rollup.local', password: 'Admin12345', role: UserRole.ADMIN },
  {
    name: 'Bruno Teixeira',
    email: 'pmo@rollup.local',
    password: 'Pmo12345678',
    role: UserRole.PMO,
  },
  {
    name: 'Diego Moura',
    email: 'diego@vertice.local',
    password: 'Parceiro123',
    role: UserRole.PARTNER,
    partner: 'Vértice Projetos',
  },
  {
    name: 'Lia Campos',
    email: 'lia@vertice.local',
    password: 'Parceiro123',
    role: UserRole.PARTNER,
    partner: 'Vértice Projetos',
  },
  {
    name: 'Rafael Nunes',
    email: 'rafael@nortesinal.local',
    password: 'Parceiro123',
    role: UserRole.PARTNER,
    partner: 'Norte Sinal Engenharia',
  },
  {
    name: 'Helena Duarte',
    email: 'helena@duarte.local',
    password: 'Parceiro123',
    role: UserRole.PARTNER,
    partner: 'Helena Duarte (PJ)',
  },
];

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

async function run() {
  dotenv.config();
  assertLocalDatabase();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const ds = app.get(DataSource);
  const log = (msg: string) => console.log(`[seed] ${msg}`);
  try {
    const partnersService = app.get(PartnersService);
    const partnerIds = new Map<string, string>();
    for (const demo of DEMO_PARTNERS) {
      let partner = await ds.getRepository(Partner).findOneBy({ name: demo.name });
      if (!partner) {
        const created = await partnersService.create(demo);
        partner = await ds.getRepository(Partner).findOneByOrFail({ id: created.id });
        log(`partner ${demo.name} created`);
      }
      partnerIds.set(demo.name, partner.id);
    }

    const users = app.get(UsersService);
    for (const demo of DEMO_USERS) {
      if (await ds.getRepository(User).existsBy({ email: demo.email })) continue;
      const { user } = await users.create({
        name: demo.name,
        email: demo.email,
        role: demo.role,
        partnerId: demo.partner ? partnerIds.get(demo.partner) : null,
      });
      // Dev only: known password so the demo account works without the access link.
      await ds
        .getRepository(User)
        .update(user.id, { passwordHash: await bcrypt.hash(demo.password, BCRYPT_ROUNDS) });
      log(`user ${demo.email} created`);
    }
    // --- domain demo data goes here (through the services, idempotent) ---
    log('done');
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
