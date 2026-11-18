import { AuditAction, Prisma, Role, SubmissionStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { HttpError } from '../utils/HttpError';
import type { AuthUser } from '../utils/jwt';
import { dateOnlyToDb, dbToDateOnly, monthsInRange, weekBounds } from '../utils/time';
import type { ListSubmissionsQuery } from '../validators/submission.validators';
import { lockUserWeeks } from './advisoryLocks';
import * as auditService from './audit.service';
import { activeLockedMonths } from './lock.service';

/**
 * Weekly submit -> approve / reject-with-reason. State machine:
 *   (none|DRAFT|REJECTED) --submit--> SUBMITTED --approve--> APPROVED
 *   SUBMITTED|APPROVED --reject(reason)--> REJECTED --submit--> SUBMITTED
 *   SUBMITTED --entry edit--> DRAFT (handled in entry.service assertEditable)
 *
 * A week is the user's entries with workDate Mon..Sun (dates are already in each project's timezone).
 * Membership is derived from (userId, workDate), so submitting never writes to TimeEntry rows.
 * Every transition takes the same per-user-week advisory lock as entry writes, and writes its audit
 * row in the same transaction.
 */

type Tx = Prisma.TransactionClient;

const submissionSelect = {
  id: true,
  weekStart: true,
  status: true,
  submittedAt: true,
  decidedAt: true,
  reason: true,
  decidedBy: { select: { id: true, name: true } },
} satisfies Prisma.WeeklySubmissionSelect;

type SubmissionRow = Prisma.WeeklySubmissionGetPayload<{ select: typeof submissionSelect }>;

function toDto(s: SubmissionRow) {
  return { ...s, weekStart: dbToDateOnly(s.weekStart) };
}

export type SubmissionDto = ReturnType<typeof toDto>;

const weekKey = (userId: string, weekStart: string) => ({ userId_weekStart: { userId, weekStart: dateOnlyToDb(weekStart) } });

// ---- Contributor ---------------------------------------------------------------------------

// The status of one of my weeks. A week nobody has submitted yet is reported as a virtual DRAFT.
export async function getMyWeek(user: AuthUser, weekStart: string): Promise<SubmissionDto | (Omit<SubmissionDto, 'id'> & { id: null })> {
  const row = await prisma.weeklySubmission.findUnique({ where: weekKey(user.id, weekStart), select: submissionSelect });
  if (row) return toDto(row);
  return { id: null, weekStart, status: SubmissionStatus.DRAFT, submittedAt: null, decidedAt: null, reason: null, decidedBy: null };
}

export async function submitWeek(user: AuthUser, weekStart: string): Promise<SubmissionDto> {
  const { weekEnd } = weekBounds(weekStart);

  return prisma.$transaction(async (tx) => {
    await lockUserWeeks(tx, user.id, [weekStart]);

    const existing = await tx.weeklySubmission.findUnique({
      where: weekKey(user.id, weekStart),
      select: { id: true, status: true, reason: true },
    });
    if (existing?.status === SubmissionStatus.SUBMITTED) throw HttpError.conflict('This week is already submitted and waiting for approval');
    if (existing?.status === SubmissionStatus.APPROVED) throw HttpError.conflict('This week is already approved');

    const [totals] = await tx.$queryRaw<{ entries: bigint; hours: Prisma.Decimal }[]>`
      SELECT COUNT(*) AS entries, COALESCE(SUM(hours), 0)::numeric AS hours
      FROM "TimeEntry"
      WHERE "userId" = ${user.id}::uuid AND "workDate" BETWEEN ${weekStart}::date AND ${weekEnd}::date`;
    const entryCount = Number(totals.entries);
    if (entryCount === 0) throw HttpError.badRequest('There are no hours to submit for this week');

    const data = {
      status: SubmissionStatus.SUBMITTED,
      submittedAt: new Date(),
      decidedById: null,
      decidedAt: null,
      reason: null,
    };
    const row = existing
      ? await tx.weeklySubmission.update({ where: { id: existing.id }, data, select: submissionSelect })
      : await tx.weeklySubmission.create({
          data: { userId: user.id, weekStart: dateOnlyToDb(weekStart), ...data },
          select: submissionSelect,
        });

    await auditService.log(tx, {
      actorId: user.id,
      action: AuditAction.SUBMIT,
      entityType: auditService.AuditEntity.WeeklySubmission,
      entityId: row.id,
      before: existing ? { status: existing.status, reason: existing.reason } : null,
      after: { status: SubmissionStatus.SUBMITTED, entryCount, totalHours: Number(totals.hours) },
    });
    return toDto(row);
  });
}

// ---- Manager -------------------------------------------------------------------------------

interface TeamRow {
  id: string;
  weekStart: Date;
  status: SubmissionStatus;
  submittedAt: Date | null;
  decidedAt: Date | null;
  userId: string;
  userName: string;
  totalHours: Prisma.Decimal;
  billableHours: Prisma.Decimal;
}

/**
 * My direct reports' weeks in one status, with hour totals, in ONE query (no N+1).
 * Pending (SUBMITTED) oldest first so nothing waits forever; decided weeks newest first. Always bounded by `limit`.
 */
export async function listTeamSubmissions(manager: AuthUser, query: ListSubmissionsQuery) {
  // Direction comes from a fixed whitelist, never from user input.
  const order = query.status === 'SUBMITTED' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const rows = await prisma.$queryRaw<TeamRow[]>`
    SELECT s.id, s."weekStart", s.status, s."submittedAt", s."decidedAt",
           u.id AS "userId", u.name AS "userName",
           COALESCE(SUM(e.hours), 0)::numeric AS "totalHours",
           COALESCE(SUM(e.hours) FILTER (WHERE e.billable), 0)::numeric AS "billableHours"
    FROM "WeeklySubmission" s
    JOIN "User" u ON u.id = s."userId"
    LEFT JOIN "TimeEntry" e
      ON e."userId" = s."userId" AND e."workDate" BETWEEN s."weekStart" AND s."weekStart" + 6
    WHERE u."managerId" = ${manager.id}::uuid AND s.status = ${query.status}::"SubmissionStatus"
    GROUP BY s.id, u.id
    ORDER BY s."weekStart" ${order}, u.name ASC
    LIMIT ${query.limit}`;

  return rows.map((r) => ({
    id: r.id,
    weekStart: dbToDateOnly(r.weekStart),
    status: r.status,
    submittedAt: r.submittedAt,
    decidedAt: r.decidedAt,
    user: { id: r.userId, name: r.userName },
    totalHours: Number(r.totalHours),
    billableHours: Number(r.billableHours),
  }));
}

// Who may read a submission: its owner, or the owner's manager. Anything else is a 404 (IDs don't leak).
function readScope(user: AuthUser): Prisma.WeeklySubmissionWhereInput {
  switch (user.role) {
    case Role.CONTRIBUTOR:
      return { userId: user.id };
    case Role.MANAGER:
      return { user: { managerId: user.id } };
    case Role.FINANCE:
      throw HttpError.forbidden('Your role cannot perform this action');
  }
}

const AUDIT_LIMIT = 100;

// One week for review: the submission, its entries (with project/task names) and its audit trail.
export async function getSubmission(user: AuthUser, id: string) {
  const row = await prisma.weeklySubmission.findFirst({
    where: { id, ...readScope(user) },
    select: { ...submissionSelect, userId: true, user: { select: { id: true, name: true } } },
  });
  if (!row) throw HttpError.notFound('Submission not found');

  const weekStart = dbToDateOnly(row.weekStart);
  const { weekEnd } = weekBounds(weekStart);

  const [entries, audit, lockedMonths] = await Promise.all([
    prisma.timeEntry.findMany({
      where: { userId: row.userId, workDate: { gte: row.weekStart, lte: dateOnlyToDb(weekEnd) } },
      select: {
        id: true,
        workDate: true,
        hours: true,
        billable: true,
        note: true,
        project: { select: { id: true, name: true } },
        task: { select: { id: true, name: true } },
      },
      orderBy: [{ workDate: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.auditLog.findMany({
      where: { entityType: auditService.AuditEntity.WeeklySubmission, entityId: id },
      select: { id: true, action: true, before: true, after: true, createdAt: true, actor: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
      take: AUDIT_LIMIT,
    }),
    // So the reviewer knows which days the contributor can no longer change if the week is sent back.
    activeLockedMonths(prisma, monthsInRange(weekStart, weekEnd)),
  ]);

  const { userId: _userId, user: owner, ...submission } = row;
  return {
    submission: { ...toDto(submission), user: owner },
    entries: entries.map((e) => ({ ...e, workDate: dbToDateOnly(e.workDate), hours: Number(e.hours) })),
    audit,
    lockedMonths,
  };
}

/**
 * Loads a submission for a manager decision: 404 if missing, 403 if the owner isn't my direct report.
 * Then takes the owner's week lock and re-reads the status, since an edit or another decision may
 * have landed while we waited.
 */
async function loadForDecision(tx: Tx, manager: AuthUser, id: string) {
  const sub = await tx.weeklySubmission.findUnique({
    where: { id },
    select: { userId: true, weekStart: true, user: { select: { managerId: true } } },
  });
  if (!sub) throw HttpError.notFound('Submission not found');
  if (sub.user.managerId !== manager.id) throw HttpError.forbidden("You can only review your own team's timesheets");

  await lockUserWeeks(tx, sub.userId, [dbToDateOnly(sub.weekStart)]);
  return tx.weeklySubmission.findUniqueOrThrow({ where: { id }, select: { status: true } });
}

export async function approveSubmission(manager: AuthUser, id: string): Promise<SubmissionDto> {
  return prisma.$transaction(async (tx) => {
    const current = await loadForDecision(tx, manager, id);
    if (current.status !== SubmissionStatus.SUBMITTED) {
      throw HttpError.conflict(`Only submitted weeks can be approved; this week is ${current.status.toLowerCase()}`);
    }

    const row = await tx.weeklySubmission.update({
      where: { id },
      data: { status: SubmissionStatus.APPROVED, decidedById: manager.id, decidedAt: new Date() },
      select: submissionSelect,
    });
    await auditService.log(tx, {
      actorId: manager.id,
      action: AuditAction.APPROVE,
      entityType: auditService.AuditEntity.WeeklySubmission,
      entityId: id,
      before: { status: current.status },
      after: { status: SubmissionStatus.APPROVED },
    });
    return toDto(row);
  });
}

// Rejecting an APPROVED week is how a manager reopens it for corrections (README: edit after approval).
// Allowed even when the week overlaps a locked month (README "Lock vs submissions"): reject never writes
// TimeEntry, and the contributor can then change only the days outside the locked month.
export async function rejectSubmission(manager: AuthUser, id: string, reason: string): Promise<SubmissionDto> {
  return prisma.$transaction(async (tx) => {
    const current = await loadForDecision(tx, manager, id);
    if (current.status !== SubmissionStatus.SUBMITTED && current.status !== SubmissionStatus.APPROVED) {
      throw HttpError.conflict(`Only submitted or approved weeks can be rejected; this week is ${current.status.toLowerCase()}`);
    }

    const row = await tx.weeklySubmission.update({
      where: { id },
      data: { status: SubmissionStatus.REJECTED, decidedById: manager.id, decidedAt: new Date(), reason },
      select: submissionSelect,
    });
    await auditService.log(tx, {
      actorId: manager.id,
      action: AuditAction.REJECT,
      entityType: auditService.AuditEntity.WeeklySubmission,
      entityId: id,
      before: { status: current.status },
      after: { status: SubmissionStatus.REJECTED, reason },
    });
    return toDto(row);
  });
}
