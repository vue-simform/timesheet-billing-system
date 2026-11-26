import { AuditAction, Prisma, type SubmissionStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { hasDbErrorTag } from '../utils/dbErrors';
import { HttpError } from '../utils/HttpError';
import type { AuthUser } from '../utils/jwt';
import { dateOnlyToDb, dbToDateOnly, monthBounds, monthLabel, monthOf } from '../utils/time';
import * as auditService from './audit.service';

/**
 * Period lock (README "Design decisions"). Finance locks a calendar month for ALL projects; from then on the
 * enforce_period_lock trigger rejects every TimeEntry write in that month, whoever makes it.
 *
 * Concurrency: each write here starts with LOCK TABLE ... SHARE ROW EXCLUSIVE (serialises lock/unlock/relock),
 * and the LockedPeriod trigger takes the month's advisory lock EXCLUSIVE. Entry writes take it SHARED in their
 * own trigger, so a new lock waits for in-flight entry writes to commit, and every later write sees the lock.
 */

type Tx = Prisma.TransactionClient;

const MAX_LOCKS_PER_YEAR = 200; // 12 months, plus room for unlock/relock history
const PENDING_LIMIT = 100;

const lockSelect = {
  id: true,
  periodStart: true,
  periodEnd: true,
  lockedAt: true,
  unlockedAt: true,
  unlockReason: true,
  lockedBy: { select: { id: true, name: true } },
  unlockedBy: { select: { id: true, name: true } },
} satisfies Prisma.LockedPeriodSelect;

type LockRow = Prisma.LockedPeriodGetPayload<{ select: typeof lockSelect }>;

function toDto(row: LockRow) {
  const periodStart = dbToDateOnly(row.periodStart);
  return {
    ...row,
    month: monthOf(periodStart),
    periodStart,
    periodEnd: dbToDateOnly(row.periodEnd),
    active: row.unlockedAt === null,
  };
}

export type LockDto = ReturnType<typeof toDto>;

async function lockTable(tx: Tx) {
  await tx.$executeRaw`LOCK TABLE "LockedPeriod" IN SHARE ROW EXCLUSIVE MODE`;
}

// All lock rows (active and unlocked) for one year, in month order, oldest lock first within a month.
export async function listLocks(year: number): Promise<LockDto[]> {
  const rows = await prisma.lockedPeriod.findMany({
    where: { periodStart: { gte: dateOnlyToDb(`${year}-01-01`), lte: dateOnlyToDb(`${year}-12-01`) } },
    select: lockSelect,
    orderBy: [{ periodStart: 'asc' }, { lockedAt: 'asc' }],
    take: MAX_LOCKS_PER_YEAR,
  });
  return rows.map(toDto);
}

interface PendingRow {
  userId: string;
  userName: string;
  weekStart: Date;
  status: SubmissionStatus | null;
  hours: Prisma.Decimal;
  total: bigint;
}

/**
 * Weeks with hours in the month that aren't APPROVED yet (never submitted, DRAFT, SUBMITTED or REJECTED).
 * Locking is still allowed; Finance sees these as a warning. One aggregate over the workDate index, bounded.
 */
export async function pendingWeeks(month: string) {
  const { start, end } = monthBounds(month);
  const rows = await prisma.$queryRaw<PendingRow[]>`
    SELECT w."userId", u.name AS "userName", w."weekStart", s.status, w.hours,
           COUNT(*) OVER () AS total
    FROM (
      SELECT e."userId", date_trunc('week', e."workDate"::timestamp)::date AS "weekStart",
             SUM(e.hours)::numeric AS hours
      FROM "TimeEntry" e
      WHERE e."workDate" BETWEEN ${start}::date AND ${end}::date
      GROUP BY 1, 2
    ) w
    JOIN "User" u ON u.id = w."userId"
    LEFT JOIN "WeeklySubmission" s ON s."userId" = w."userId" AND s."weekStart" = w."weekStart"
    WHERE s.status IS DISTINCT FROM 'APPROVED'
    ORDER BY w."weekStart" ASC, u.name ASC
    LIMIT ${PENDING_LIMIT}`;

  return {
    pendingWeeks: rows.map((r) => ({
      user: { id: r.userId, name: r.userName },
      weekStart: dbToDateOnly(r.weekStart),
      status: r.status ?? 'DRAFT',
      // Hours of that week that fall inside the month (a week can straddle two months).
      hoursInMonth: Number(r.hours),
    })),
    pendingTotal: rows.length > 0 ? Number(rows[0].total) : 0,
  };
}

/**
 * Locks a month. If an earlier lock of the same month was unlocked, this inserts a NEW row and audits it as
 * RELOCK with a reference to the previous lock; otherwise it's a LOCK. 409 if the month is already locked.
 */
export async function lockMonth(finance: AuthUser, month: string) {
  const { start, end } = monthBounds(month);

  let lock: LockDto;
  try {
    lock = await prisma.$transaction(async (tx) => {
      await lockTable(tx);

      const previous = await tx.lockedPeriod.findFirst({
        where: { periodStart: dateOnlyToDb(start) },
        orderBy: { lockedAt: 'desc' },
        select: { id: true, unlockedAt: true, unlockReason: true },
      });
      if (previous && previous.unlockedAt === null) throw HttpError.conflict(`${monthLabel(month)} is already locked`);

      // The LockedPeriod trigger waits here for in-flight entry writes in this month to commit.
      const row = await tx.lockedPeriod.create({
        data: { periodStart: dateOnlyToDb(start), periodEnd: dateOnlyToDb(end), lockedById: finance.id },
        select: lockSelect,
      });

      await auditService.log(tx, {
        actorId: finance.id,
        action: previous ? AuditAction.RELOCK : AuditAction.LOCK,
        entityType: auditService.AuditEntity.LockedPeriod,
        entityId: row.id,
        before: previous
          ? { previousLockId: previous.id, unlockedAt: previous.unlockedAt!.toISOString(), unlockReason: previous.unlockReason }
          : null,
        after: { month, periodStart: start, periodEnd: end },
      });
      return toDto(row);
    });
  } catch (err) {
    // Belt and braces: the trigger's one-active-lock rule, should anything get past the check above.
    if (hasDbErrorTag(err, 'PERIOD_ALREADY_LOCKED')) throw HttpError.conflict(`${monthLabel(month)} is already locked`);
    throw err;
  }

  // After commit: no write in this month can land any more, so this list is final apart from approvals.
  return { lock, ...(await pendingWeeks(month)) };
}

// Stretch: unlock with a reason. The row stays (history); relocking later inserts a new row.
export async function unlockPeriod(finance: AuthUser, id: string, reason: string): Promise<LockDto> {
  return prisma.$transaction(async (tx) => {
    await lockTable(tx);

    const current = await tx.lockedPeriod.findUnique({ where: { id }, select: { unlockedAt: true, periodStart: true } });
    if (!current) throw HttpError.notFound('Lock not found');
    if (current.unlockedAt !== null) throw HttpError.conflict('This lock has already been removed');

    const unlockedAt = new Date();
    const row = await tx.lockedPeriod.update({
      where: { id },
      data: { unlockedAt, unlockedById: finance.id, unlockReason: reason },
      select: lockSelect,
    });

    await auditService.log(tx, {
      actorId: finance.id,
      action: AuditAction.UNLOCK,
      entityType: auditService.AuditEntity.LockedPeriod,
      entityId: id,
      before: { month: monthOf(dbToDateOnly(current.periodStart)), active: true },
      after: { active: false, unlockedAt: unlockedAt.toISOString(), reason },
    });
    return toDto(row);
  });
}

/**
 * Months (YYYY-MM) with an active lock among the given months. Used by the entry pre-check (inside the
 * write's transaction) and by the weekly grid to show locked days read-only.
 */
export async function activeLockedMonths(db: Tx | typeof prisma, months: string[]): Promise<string[]> {
  const unique = [...new Set(months)];
  if (unique.length === 0) return [];
  const rows = await db.lockedPeriod.findMany({
    where: { periodStart: { in: unique.map((m) => dateOnlyToDb(monthBounds(m).start)) }, unlockedAt: null },
    select: { periodStart: true },
    orderBy: { periodStart: 'asc' },
  });
  return rows.map((r) => monthOf(dbToDateOnly(r.periodStart)));
}
