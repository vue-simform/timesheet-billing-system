import { DateTime, IANAZone } from 'luxon';

/**
 * The single home for date/time rules (see README "Timezone rule").
 * - Calendar dates travel as 'YYYY-MM-DD' strings.
 * - @db.Date columns come back from Prisma as JS Dates at UTC midnight, so always read them in UTC.
 * - Never use the server's local timezone.
 */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

export function isValidTimeZone(tz: string): boolean {
  return IANAZone.isValidZone(tz);
}

// True only for real calendar dates: rejects 2026-02-30, 2026-13-01, etc.
export function isRealDate(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const dt = DateTime.fromISO(value, { zone: 'utc' });
  return dt.isValid && dt.toISODate() === value;
}

export function isLocalDateTime(value: string): boolean {
  return LOCAL_DATE_TIME.test(value) && DateTime.fromISO(value, { zone: 'utc' }).isValid;
}

// 'YYYY-MM-DD' -> Date at UTC midnight (what Prisma expects for @db.Date).
export function dateOnlyToDb(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

// Prisma @db.Date value -> 'YYYY-MM-DD'.
export function dbToDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * Timezone rule: an entry lands on the calendar date in the PROJECT's home timezone.
 * `startedAt` is wall-clock time (no offset) in the client's IANA timezone.
 * Example: 2026-11-18T06:00 in Asia/Kolkata for an America/New_York project -> 2026-11-17.
 */
export function workDateFromLocalStart(startedAt: string, clientTimeZone: string, projectTimeZone: string): string {
  const local = DateTime.fromISO(startedAt, { zone: clientTimeZone });
  if (!local.isValid) throw new RangeError(`Invalid start time "${startedAt}" in ${clientTimeZone}`);
  return local.setZone(projectTimeZone).toISODate()!;
}

// Weeks run Monday to Sunday.
export function weekBounds(date: string): { weekStart: string; weekEnd: string } {
  const d = DateTime.fromISO(date, { zone: 'utc' });
  return {
    weekStart: d.startOf('week').toISODate()!,
    weekEnd: d.endOf('week').toISODate()!,
  };
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isMonth(value: string): boolean {
  return MONTH.test(value);
}

// 'YYYY-MM-DD' -> 'YYYY-MM'. Locks cover calendar months of workDate (already the project-local date).
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

// 'YYYY-MM' -> first and last day of that month.
export function monthBounds(month: string): { start: string; end: string } {
  const d = DateTime.fromISO(`${month}-01`, { zone: 'utc' });
  return { start: d.toISODate()!, end: d.endOf('month').toISODate()! };
}

// Every month ('YYYY-MM') touched by an inclusive date range. Callers bound the range (validators).
export function monthsInRange(from: string, to: string): string[] {
  const months: string[] = [];
  const last = DateTime.fromISO(to, { zone: 'utc' }).startOf('month');
  for (let d = DateTime.fromISO(from, { zone: 'utc' }).startOf('month'); d <= last; d = d.plus({ months: 1 })) {
    months.push(d.toFormat('yyyy-MM'));
  }
  return months;
}

// 'YYYY-MM' -> 'October 2026' (fixed English locale, for API messages).
export function monthLabel(month: string): string {
  return DateTime.fromISO(`${month}-01`, { zone: 'utc', locale: 'en' }).toFormat('LLLL yyyy');
}

export function daysBetween(from: string, to: string): number {
  return DateTime.fromISO(to, { zone: 'utc' }).diff(DateTime.fromISO(from, { zone: 'utc' }), 'days').days;
}
