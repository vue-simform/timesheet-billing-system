/**
 * Calendar dates are plain 'YYYY-MM-DD' strings. All arithmetic happens in UTC so the browser's
 * own timezone can never shift a day (weeks run Monday to Sunday, as on the server).
 */

const DAY_MS = 86_400_000;

function parse(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function format(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return format(new Date(parse(date).getTime() + days * DAY_MS));
}

export function mondayOf(date: string): string {
  const dow = parse(date).getUTCDay(); // 0 = Sunday
  return addDays(date, dow === 0 ? -6 : 1 - dow);
}

export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

// Today's calendar date in the given IANA timezone (the user's profile timezone).
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

const dayLabel = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const rangeLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function formatDay(date: string): string {
  return dayLabel.format(parse(date));
}

const weekdayLabel = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const dayMonthLabel = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// Grid column headers: "Mon" on top, "19 Oct" below.
export function formatWeekday(date: string): string {
  return weekdayLabel.format(parse(date));
}

export function formatDayMonth(date: string): string {
  return dayMonthLabel.format(parse(date));
}

export function isWeekend(date: string): boolean {
  const dow = parse(date).getUTCDay();
  return dow === 0 || dow === 6;
}

export function formatWeek(monday: string): string {
  return `${rangeLabel.format(parse(monday))} – ${rangeLabel.format(parse(addDays(monday, 6)))}`;
}

const monthLabel = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthShortLabel = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' });

// 'YYYY-MM' -> 'October 2026'
export function formatMonth(month: string): string {
  return monthLabel.format(parse(`${month}-01`));
}

// 'YYYY-MM' plus n months (n may be negative) -> 'YYYY-MM'
export function addMonths(month: string, n: number): string {
  const d = parse(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return format(d).slice(0, 7);
}

// Inclusive count of months from `from` to `to` (both 'YYYY-MM').
export function monthSpan(from: string, to: string): number {
  const index = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  return index(to) - index(from) + 1;
}

// 'YYYY-MM' -> 'Oct'
export function formatMonthShort(month: string): string {
  return monthShortLabel.format(parse(`${month}-01`));
}

// A server timestamp (ISO with offset) shown in the viewer's profile timezone.
export function formatDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso));
}

// Hours with at most 2 decimals and no trailing zeros: 8, 7.5, 1.25.
export function formatHours(h: number): string {
  return Number.isInteger(h) ? String(h) : h.toFixed(2).replace(/0$/, '');
}

export function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && format(parse(value)) === value;
}
