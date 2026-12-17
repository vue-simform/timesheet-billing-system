import type { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/**
 * Transaction-scoped Postgres advisory locks (released on commit/rollback).
 *
 * Lock order is always: the TimeEntry row (update/delete only, lockMyEntry in entry.service) THEN user-days (sorted)
 * THEN user-weeks (sorted). Entry writes take days and weeks;
 * submit/approve/reject take only the week lock. A single global order means no deadlocks.
 * Key spaces are kept apart with a 'day:'/'week:' prefix.
 */

async function lockInOrder(tx: Tx, userId: string, keys: string[]) {
  const sorted = [...new Set(keys)].sort((a, b) => a.localeCompare(b));
  // Sequential on purpose: acquiring in a fixed order is what prevents deadlocks.
  for (const key of sorted) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${key}))`; // NOSONAR
  }
}

// Serialises all entry writes for one user+day, so two concurrent saves can't both pass the 24 h check.
export function lockUserDays(tx: Tx, userId: string, dates: string[]) {
  return lockInOrder(tx, userId, dates.map((d) => 'day:' + d));
}

// Serialises entry writes against submit/approve/reject of the same user-week.
export function lockUserWeeks(tx: Tx, userId: string, weekStarts: string[]) {
  return lockInOrder(tx, userId, weekStarts.map((w) => 'week:' + w));
}
