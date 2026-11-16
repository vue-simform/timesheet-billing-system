import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

// Tests never touch the dev database: use TEST_DATABASE_URL, or the dev URL with "_test" appended to the db name.
export function getTestDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  const base = explicit ?? process.env.DATABASE_URL ?? 'postgresql://timesheet:timesheet@localhost:5432/timesheet';
  const url = new URL(base);
  if (!explicit) url.pathname = `${url.pathname.replace(/\/$/, '')}_test`;

  if (!url.pathname.endsWith('_test')) {
    throw new Error(`Refusing to run tests against "${url.pathname}": test database name must end with _test`);
  }
  return url.toString();
}
