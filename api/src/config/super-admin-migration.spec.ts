import { QueryRunner } from 'typeorm';

import { SuperAdmin1796821359272 } from '../migrations/1796821359272-SuperAdmin';

// Lives outside src/migrations: every file there is loaded as a migration.
describe('SuperAdmin migration: never leaves a server database without a superadmin', () => {
  const run = (count: { admins: number; supers: number }, options: Record<string, unknown>) => {
    const query = jest.fn((sql: string) =>
      Promise.resolve(sql.trimStart().startsWith('SELECT') ? [count] : []),
    );
    const runner = { query, connection: { options } } as unknown as QueryRunner;
    return new SuperAdmin1796821359272().up(runner);
  };
  const server = { url: 'postgres://app:secret@db.example.com:5432/rollup' };

  it('stops the deploy when a server database has admins but no superadmin', async () => {
    await expect(run({ admins: 2, supers: 0 }, server)).rejects.toThrow(/no superadmin/);
  });

  it('passes when the e-mail matched', async () => {
    await expect(run({ admins: 2, supers: 1 }, server)).resolves.toBeUndefined();
  });

  it('passes on an empty database (the first admin comes from seed:admin)', async () => {
    await expect(run({ admins: 0, supers: 0 }, server)).resolves.toBeUndefined();
  });

  it('leaves local databases alone (development and CI)', async () => {
    await expect(run({ admins: 2, supers: 0 }, { host: 'localhost' })).resolves.toBeUndefined();
    await expect(
      run({ admins: 2, supers: 0 }, { url: 'postgres://u:p@127.0.0.1:5432/rollup' }),
    ).resolves.toBeUndefined();
  });
});
