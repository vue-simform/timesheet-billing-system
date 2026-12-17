import { execSync } from 'node:child_process';
import path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { getTestDatabaseUrl } from './testDb';
import { seedDemoData } from '../src/scripts/seed';

// Drops everything in the test database. TRUNCATE is not an option: the database refuses it (forbid_truncate), and
// tests must never switch those triggers off.
async function dropTestSchema(url: string) {
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    await db.$executeRaw`DROP SCHEMA IF EXISTS public CASCADE`;
    await db.$executeRaw`CREATE SCHEMA public`;
  } catch (err) {
    // First run: the test database doesn't exist yet and `migrate deploy` creates it. Prisma sets no errorCode here,
    // so match the message. Anything else (e.g. Postgres is down) is a real failure.
    if (!(err instanceof Prisma.PrismaClientInitializationError && /Database .* does not exist/.test(err.message))) throw err;
  } finally {
    await db.$disconnect();
  }
}

// Once per `npm test`: start from an empty schema, apply every migration, then load the deterministic seed.
// getTestDatabaseUrl() refuses any db not named *_test.
export default async function setup() {
  const url = getTestDatabaseUrl();
  await dropTestSchema(url);

  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });

  const db = new PrismaClient({ datasourceUrl: url });
  try {
    await seedDemoData(db);
  } finally {
    await db.$disconnect();
  }
}
