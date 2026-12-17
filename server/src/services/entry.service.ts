import { AuditAction, Prisma, Role, SubmissionStatus, type TimeEntry } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { HttpError } from '../utils/HttpError';
import type { AuthUser } from '../utils/jwt';
import { dateOnlyToDb, dbToDateOnly, monthLabel, monthOf, monthsInRange, weekBounds, workDateFromLocalStart } from '../utils/time';
import type { CreateEntryInput, ListEntriesQuery, UpdateEntryInput } from '../validators/entry.validators';
import { lockUserDays, lockUserWeeks } from './advisoryLocks';
import * as auditService from './audit.service';
import { activeLockedMonths } from './lock.service';
import { projectScope } from './project.service';

export const DAY_WARN_HOURS = 12;
export const WEEK_WARN_HOURS = 60;
export const DAY_MAX_HOURS = 24;

type Tx = Prisma.TransactionClient;

export interface EntryWarning {
  code: 'DAY_OVER_12H' | 'WEEK_OVER_60H';
  message: string;
  date: string;
  totalHours: number;
}

const entrySelect = {
  id: true,
  projectId: true,
  taskId: true,
  workDate: true,
  hours: true,
  billable: true,
  note: true,
  submissionId: true,
  updatedAt: true,
} satisfies Prisma.TimeEntrySelect;

type EntryRow = Pick<TimeEntry, keyof typeof entrySelect>;

// API shape: plain date string and numeric hours (0.25 steps are exact in binary floating point).
function toDto(e: EntryRow) {
  return { ...e, workDate: dbToDateOnly(e.workDate), hours: Number(e.hours) };
}

export type EntryDto = ReturnType<typeof toDto>;

const contributorOnly = (user: AuthUser) => {
  if (user.role !== Role.CONTRIBUTOR) throw HttpError.forbidden('Only contributors log time');
};

/**
 * One query: the project (if this user may log to it) plus the task only if it belongs to that project.
 * Unknown or out-of-scope project -> 404 (doesn't reveal other teams' projects). Wrong task -> 400.
 */
async function resolveProjectAndTask(db: Tx | typeof prisma, user: AuthUser, projectId: string, taskId: string) {
  const project = await db.project.findFirst({
    where: { id: projectId, ...projectScope(user) },
    select: { id: true, timezone: true, tasks: { where: { id: taskId }, select: { id: true } } },
  });
  if (!project) throw HttpError.notFound('Project not found');
  if (project.tasks.length === 0) throw HttpError.badRequest('Task does not belong to this project');
  return project;
}

function resolveWorkDate(input: { workDate?: string; startedAt?: string; timezone?: string }, projectTimeZone: string) {
  if (input.workDate) return input.workDate;
  if (input.startedAt && input.timezone) return workDateFromLocalStart(input.startedAt, input.timezone, projectTimeZone);
  return undefined;
}

interface ReopenedWeek {
  id: string;
  weekStart: string;
  submittedAt: Date | null;
}

/**
 * Runs after lockUserDays, inside the write's transaction, with EVERY date the write touches
 * (old and new). Rules per week (README "Design decisions"):
 *  - APPROVED  -> 409, nothing changes (the manager must reject the week first)
 *  - SUBMITTED -> moved back to DRAFT; the caller records the audit row once the write is known
 *  - DRAFT / REJECTED / no submission -> editable as is
 *  - any date in a locked month -> 423 (checked first). This is only the friendly message: the
 *    enforce_period_lock trigger is the real guard and also catches a lock that lands after this check.
 */
async function assertEditable(tx: Tx, userId: string, dates: string[]): Promise<ReopenedWeek[]> {
  const [locked] = await activeLockedMonths(tx, dates.map((d) => monthOf(d)));
  if (locked) {
    throw HttpError.locked(`${monthLabel(locked)} is locked for invoicing. Entries in it can't be added, changed or removed.`);
  }

  const weeks = [...new Set(dates.map((d) => weekBounds(d).weekStart))].sort((a, b) => a.localeCompare(b));
  // Same lock submit/approve/reject take, so a status change can't slip in between this check and the write.
  await lockUserWeeks(tx, userId, weeks);

  const submissions = await tx.weeklySubmission.findMany({
    where: {
      userId,
      weekStart: { in: weeks.map(dateOnlyToDb) },
      status: { in: [SubmissionStatus.SUBMITTED, SubmissionStatus.APPROVED] },
    },
    select: { id: true, weekStart: true, status: true, submittedAt: true },
  });

  const approved = submissions.find((s) => s.status === SubmissionStatus.APPROVED);
  if (approved) {
    throw HttpError.conflict(
      `The week of ${dbToDateOnly(approved.weekStart)} is approved. Ask your manager to reject it before making changes.`,
    );
  }

  if (submissions.length === 0) return [];
  await tx.weeklySubmission.updateMany({
    where: { id: { in: submissions.map((s) => s.id) }, status: SubmissionStatus.SUBMITTED },
    data: { status: SubmissionStatus.DRAFT, submittedAt: null },
  });
  return submissions.map((s) => ({ id: s.id, weekStart: dbToDateOnly(s.weekStart), submittedAt: s.submittedAt }));
}

// JSON-safe copy of an entry for the audit log (evidence for invoice disputes).
function snapshot(e: EntryRow): Prisma.InputJsonObject {
  return {
    id: e.id,
    projectId: e.projectId,
    taskId: e.taskId,
    workDate: dbToDateOnly(e.workDate),
    hours: Number(e.hours),
    billable: e.billable,
    note: e.note,
  };
}

// One audit row per week that went SUBMITTED -> DRAFT, written in the same transaction as the entry change.
async function logEditAfterSubmit(
  tx: Tx,
  actorId: string,
  reopened: ReopenedWeek[],
  before: EntryRow | null,
  after: EntryRow | null,
) {
  await auditService.logMany(
    tx,
    reopened.map((week) => ({
      actorId,
      action: AuditAction.ENTRY_EDIT_AFTER_SUBMIT,
      entityType: auditService.AuditEntity.WeeklySubmission,
      entityId: week.id,
      before: { status: SubmissionStatus.SUBMITTED, submittedAt: week.submittedAt?.toISOString() ?? null, entry: before && snapshot(before) },
      after: { status: SubmissionStatus.DRAFT, entry: after && snapshot(after) },
    })),
  );
}

/**
 * Hard limit: a day's total can't exceed 24 h (throws, rolling back the transaction).
 * Soft limits: > 12 h/day or > 60 h/week come back as warnings.
 */
async function checkTotals(tx: Tx, userId: string, date: string): Promise<EntryWarning[]> {
  const { weekStart, weekEnd } = weekBounds(date);
  const [totals] = await tx.$queryRaw<{ day: Prisma.Decimal; week: Prisma.Decimal }[]>`
    SELECT COALESCE(SUM(hours) FILTER (WHERE "workDate" = ${date}::date), 0)::numeric AS day,
           COALESCE(SUM(hours), 0)::numeric AS week
    FROM "TimeEntry"
    WHERE "userId" = ${userId}::uuid AND "workDate" BETWEEN ${weekStart}::date AND ${weekEnd}::date`;

  const day = Number(totals.day);
  const week = Number(totals.week);

  if (day > DAY_MAX_HOURS) {
    throw HttpError.badRequest(`Total for ${date} would be ${day} h; a day cannot exceed ${DAY_MAX_HOURS} h`);
  }

  const warnings: EntryWarning[] = [];
  if (day > DAY_WARN_HOURS) {
    warnings.push({ code: 'DAY_OVER_12H', message: `${day} h logged on ${date}. Is that right?`, date, totalHours: day });
  }
  if (week > WEEK_WARN_HOURS) {
    warnings.push({
      code: 'WEEK_OVER_60H',
      message: `${week} h logged in the week of ${weekStart}. Is that right?`,
      date: weekStart,
      totalHours: week,
    });
  }
  return warnings;
}

function isUniqueViolation(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

const DUPLICATE_ENTRY = 'An entry for this task on this day already exists. Edit it instead.';

// My entries in the range, plus which of its months are locked (the grid shows those days read-only).
export async function listEntries(user: AuthUser, query: ListEntriesQuery): Promise<{ entries: EntryDto[]; lockedMonths: string[] }> {
  const [rows, lockedMonths] = await Promise.all([
    prisma.timeEntry.findMany({
      where: { userId: user.id, workDate: { gte: dateOnlyToDb(query.from), lte: dateOnlyToDb(query.to) } },
      select: entrySelect,
      orderBy: [{ workDate: 'asc' }, { createdAt: 'asc' }],
    }),
    activeLockedMonths(prisma, monthsInRange(query.from, query.to)),
  ]);
  return { entries: rows.map(toDto), lockedMonths };
}

export async function getEntry(user: AuthUser, id: string): Promise<EntryDto> {
  const row = await prisma.timeEntry.findFirst({ where: { id, userId: user.id }, select: entrySelect });
  if (!row) throw HttpError.notFound('Entry not found');
  return toDto(row);
}

export async function createEntry(user: AuthUser, input: CreateEntryInput) {
  contributorOnly(user);
  const project = await resolveProjectAndTask(prisma, user, input.projectId, input.taskId);
  const workDate = resolveWorkDate(input, project.timezone)!;

  try {
    return await prisma.$transaction(async (tx) => {
      await lockUserDays(tx, user.id, [workDate]);
      const reopened = await assertEditable(tx, user.id, [workDate]);

      const row = await tx.timeEntry.create({
        data: {
          userId: user.id,
          projectId: input.projectId,
          taskId: input.taskId,
          workDate: dateOnlyToDb(workDate),
          hours: input.hours,
          billable: input.billable,
          note: input.note ?? null,
        },
        select: entrySelect,
      });
      await logEditAfterSubmit(tx, user.id, reopened, null, row);
      const warnings = await checkTotals(tx, user.id, workDate);
      return { entry: toDto(row), warnings };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw HttpError.conflict(DUPLICATE_ENTRY);
    throw err;
  }
}

/**
 * Loads my entry for a change and locks its row until the transaction ends (404 if it isn't mine or is gone).
 * Must be the FIRST step of an update or delete: a simultaneous change to the same entry waits here, then sees the
 * committed row. Reading before locking would let the second write check the wrong day/week and undo the first.
 */
async function lockMyEntry(tx: Tx, userId: string, id: string): Promise<EntryRow> {
  await tx.$queryRaw`SELECT id FROM "TimeEntry" WHERE id = ${id}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`;
  const row = await tx.timeEntry.findFirst({ where: { id, userId }, select: entrySelect });
  if (!row) throw HttpError.notFound('Entry not found');
  return row;
}

export async function updateEntry(user: AuthUser, id: string, input: UpdateEntryInput) {
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await lockMyEntry(tx, user.id, id);

      const projectId = input.projectId ?? existing.projectId;
      const taskId = input.taskId ?? existing.taskId;
      const project = await resolveProjectAndTask(tx, user, projectId, taskId);

      const oldDate = dbToDateOnly(existing.workDate);
      const newDate = resolveWorkDate(input, project.timezone) ?? oldDate;

      await lockUserDays(tx, user.id, [oldDate, newDate]);
      const reopened = await assertEditable(tx, user.id, [oldDate, newDate]);

      // Ownership is re-checked inside the write itself.
      const { count } = await tx.timeEntry.updateMany({
        where: { id, userId: user.id },
        data: {
          projectId,
          taskId,
          workDate: dateOnlyToDb(newDate),
          ...(input.hours !== undefined && { hours: input.hours }),
          ...(input.billable !== undefined && { billable: input.billable }),
          ...(input.note !== undefined && { note: input.note }),
        },
      });
      if (count === 0) throw HttpError.notFound('Entry not found');

      const row = await tx.timeEntry.findUniqueOrThrow({ where: { id }, select: entrySelect });
      await logEditAfterSubmit(tx, user.id, reopened, existing, row);
      const warnings = await checkTotals(tx, user.id, newDate);
      return { entry: toDto(row), warnings };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw HttpError.conflict(DUPLICATE_ENTRY);
    throw err;
  }
}

export async function deleteEntry(user: AuthUser, id: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const existing = await lockMyEntry(tx, user.id, id);
    const date = dbToDateOnly(existing.workDate);

    await lockUserDays(tx, user.id, [date]);
    const reopened = await assertEditable(tx, user.id, [date]);
    const { count } = await tx.timeEntry.deleteMany({ where: { id, userId: user.id } });
    if (count === 0) throw HttpError.notFound('Entry not found');
    await logEditAfterSubmit(tx, user.id, reopened, existing, null);
  });
}
