import { execSync } from 'node:child_process';
import path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { getTestDatabaseUrl } from './testDb';
import { seedDemoData } from '../src/scripts/seed';

// Once per `npm test`: bring the test database up to the latest migration (non-destructive),
// empty its tables, then load the deterministic seed. getTestDatabaseUrl() refuses any db not named *_test.
export default async function setup() {
  const url = getTestDatabaseUrl();

  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });

  const db = new PrismaClient({ datasourceUrl: url });
  try {
    // Table names come from the catalog, not user input. TRUNCATE skips row triggers (AuditLog guard).
    const tables = await db.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    if (tables.length > 0) {
      const list = tables.map((t) => `"public"."${t.tablename.replaceAll('"', '""')}"`).join(', ');
      await db.$executeRaw(Prisma.sql`TRUNCATE TABLE ${Prisma.raw(list)} RESTART IDENTITY CASCADE`);
    }
    await seedDemoData(db);
  } finally {
    await db.$disconnect();
  }
}
