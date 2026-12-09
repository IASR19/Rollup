import 'reflect-metadata';

import * as bcrypt from 'bcryptjs';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';

import { UserRole } from '../common/types/cls-user';
import { createBaseDbOptions } from '../config/database.config';
import { User } from '../modules/users/entities/user.entity';
import { BCRYPT_ROUNDS } from '../modules/users/users.service';

dotenv.config();

/**
 * PRODUCTION bootstrap: creates the first ADMIN from environment variables, only if no ADMIN exists.
 * That first ADMIN is the superadmin (AI management and project creation).
 * No demo data and no known credentials. Remove the BOOTSTRAP_* variables after running.
 */
async function run() {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const name = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'Administrador';
  if (!email || !password)
    throw new Error('Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD.');
  if (password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error(
      'BOOTSTRAP_ADMIN_PASSWORD must have at least 12 characters with letters and numbers.',
    );
  }

  const ds = await new DataSource(createBaseDbOptions((key) => process.env[key])).initialize();
  try {
    const repo = ds.getRepository(User);
    if (await repo.existsBy({ role: UserRole.ADMIN })) {
      console.log('[seed:admin] an ADMIN already exists — nothing to do.');
      return;
    }
    await repo.insert({
      name,
      email,
      role: UserRole.ADMIN,
      superAdmin: true,
      partnerId: null,
      active: true,
      passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
    });
    console.log(`[seed:admin] ADMIN ${email} created (superadmin).`);
  } finally {
    await ds.destroy();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
