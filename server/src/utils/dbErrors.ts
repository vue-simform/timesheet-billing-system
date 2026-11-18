/**
 * Errors raised by our own Postgres triggers start with a fixed tag (see the period-lock migration).
 * Prisma wraps them in different error classes depending on the call (model query vs raw SQL),
 * so the tag in the message is the stable thing to match on.
 */
export type DbErrorTag = 'PERIOD_LOCKED' | 'PERIOD_ALREADY_LOCKED' | 'LOCK_HISTORY_IMMUTABLE';

export function hasDbErrorTag(err: unknown, tag: DbErrorTag): boolean {
  return err instanceof Error && new RegExp(`\\b${tag}:`).test(err.message);
}
