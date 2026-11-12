import { Prisma, Role, type TimeEntry } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { HttpError } from '../utils/HttpError';
import type { AuthUser } from '../utils/jwt';
import { dateOnlyToDb, dbToDateOnly, weekBounds, workDateFromLocalStart } from '../utils/time';
import type { CreateEntryInput, ListEntriesQuery, UpdateEntryInput } from '../validators/entry.validators';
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
async function resolveProjectAndTask(user: AuthUser, projectId: string, taskId: string) {
  const project = await prisma.project.findFirst({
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

/**
 * Serialises all writes for one user+day, so two concurrent saves can't both pass the 24 h check.
 * Dates are locked in sorted order so a date-moving update can't deadlock with another request.
 */
async function lockUserDays(tx: Tx, userId: string, dates: string[]) {
  for (const date of [...new Set(dates)].sort()) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${date}))`;
  }
}

/**
 * Phase 3 (approved week -> 409) and Phase 4 (locked period -> 423) plug in here.
 * Receives every date the write touches: the old date (edit/delete) and the new date (create/edit).
 */
async function assertEditable(_tx: Tx, _userId: string, _dates: string[]) {
  // Intentionally empty until Phase 3/4.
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

export async function listEntries(user: AuthUser, query: ListEntriesQuery): Promise<EntryDto[]> {
  const rows = await prisma.timeEntry.findMany({
    where: { userId: user.id, workDate: { gte: dateOnlyToDb(query.from), lte: dateOnlyToDb(query.to) } },
    select: entrySelect,
    orderBy: [{ workDate: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(toDto);
}

export async function getEntry(user: AuthUser, id: string): Promise<EntryDto> {
  const row = await prisma.timeEntry.findFirst({ where: { id, userId: user.id }, select: entrySelect });
  if (!row) throw HttpError.notFound('Entry not found');
  return toDto(row);
}

export async function createEntry(user: AuthUser, input: CreateEntryInput) {
  contributorOnly(user);
  const project = await resolveProjectAndTask(user, input.projectId, input.taskId);
  const workDate = resolveWorkDate(input, project.timezone)!;

  try {
    return await prisma.$transaction(async (tx) => {
      await lockUserDays(tx, user.id, [workDate]);
      await assertEditable(tx, user.id, [workDate]);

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
      const warnings = await checkTotals(tx, user.id, workDate);
      return { entry: toDto(row), warnings };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw HttpError.conflict(DUPLICATE_ENTRY);
    throw err;
  }
}

export async function updateEntry(user: AuthUser, id: string, input: UpdateEntryInput) {
  const existing = await prisma.timeEntry.findFirst({
    where: { id, userId: user.id },
    select: { projectId: true, taskId: true, workDate: true },
  });
  if (!existing) throw HttpError.notFound('Entry not found');

  const projectId = input.projectId ?? existing.projectId;
  const taskId = input.taskId ?? existing.taskId;
  const project = await resolveProjectAndTask(user, projectId, taskId);

  const oldDate = dbToDateOnly(existing.workDate);
  const newDate = resolveWorkDate(input, project.timezone) ?? oldDate;

  try {
    return await prisma.$transaction(async (tx) => {
      await lockUserDays(tx, user.id, [oldDate, newDate]);
      await assertEditable(tx, user.id, [oldDate, newDate]);

      // Ownership is re-checked inside the write itself; count 0 means it vanished meanwhile.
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
      const warnings = await checkTotals(tx, user.id, newDate);
      return { entry: toDto(row), warnings };
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw HttpError.conflict(DUPLICATE_ENTRY);
    throw err;
  }
}

export async function deleteEntry(user: AuthUser, id: string): Promise<void> {
  const existing = await prisma.timeEntry.findFirst({ where: { id, userId: user.id }, select: { workDate: true } });
  if (!existing) throw HttpError.notFound('Entry not found');
  const date = dbToDateOnly(existing.workDate);

  await prisma.$transaction(async (tx) => {
    await lockUserDays(tx, user.id, [date]);
    await assertEditable(tx, user.id, [date]);
    const { count } = await tx.timeEntry.deleteMany({ where: { id, userId: user.id } });
    if (count === 0) throw HttpError.notFound('Entry not found');
  });
}
