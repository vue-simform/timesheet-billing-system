import {
  daysBetween,
  dbToDateOnly,
  dateOnlyToDb,
  isMonth,
  isRealDate,
  isValidTimeZone,
  monthBounds,
  monthLabel,
  monthOf,
  monthsInRange,
  weekBounds,
  workDateFromLocalStart,
} from '../src/utils/time';

describe('workDateFromLocalStart (timezone rule)', () => {
  it('puts 06:00 Nov 18 IST on Nov 17 for a New York project', () => {
    expect(workDateFromLocalStart('2026-11-18T06:00', 'Asia/Kolkata', 'America/New_York')).toBe('2026-11-17');
  });

  it('keeps the same date when both sides agree', () => {
    expect(workDateFromLocalStart('2026-11-18T14:00', 'Asia/Kolkata', 'Asia/Kolkata')).toBe('2026-11-18');
  });

  it('crosses a month boundary forward (late evening New York -> next day in Sydney)', () => {
    expect(workDateFromLocalStart('2026-10-31T20:00', 'America/New_York', 'Australia/Sydney')).toBe('2026-11-01');
  });

  it('crosses a year boundary backward', () => {
    expect(workDateFromLocalStart('2027-01-01T02:00', 'Asia/Kolkata', 'Europe/London')).toBe('2026-12-31');
  });

  it('handles the US DST change day (Nov 1, 2026)', () => {
    expect(workDateFromLocalStart('2026-11-01T01:30', 'America/New_York', 'Europe/London')).toBe('2026-11-01');
  });
});

describe('isRealDate', () => {
  it.each(['2026-02-28', '2028-02-29', '2026-12-31'])('accepts %s', (d) => expect(isRealDate(d)).toBe(true));
  it.each(['2026-02-30', '2026-02-29', '2026-13-01', '2026-00-10', '2026-1-5', '26-01-05', '2026-01-05T00:00'])(
    'rejects %s',
    (d) => expect(isRealDate(d)).toBe(false),
  );
});

describe('isValidTimeZone', () => {
  it('accepts IANA names', () => expect(isValidTimeZone('America/New_York')).toBe(true));
  it('rejects unknown names', () => expect(isValidTimeZone('Mars/Base')).toBe(false));
});

describe('weekBounds (Monday to Sunday)', () => {
  it('maps a Wednesday to its Monday and Sunday', () => {
    expect(weekBounds('2026-11-18')).toEqual({ weekStart: '2026-11-16', weekEnd: '2026-11-22' });
  });
  it('treats Sunday as the end of the week', () => {
    expect(weekBounds('2026-11-22')).toEqual({ weekStart: '2026-11-16', weekEnd: '2026-11-22' });
  });
  it('spans a month boundary', () => {
    expect(weekBounds('2026-11-01')).toEqual({ weekStart: '2026-10-26', weekEnd: '2026-11-01' });
  });
});

describe('month helpers (lock granularity)', () => {
  it.each([
    ['2026-10', '2026-10-01', '2026-10-31'],
    ['2026-11', '2026-11-01', '2026-11-30'],
    ['2028-02', '2028-02-01', '2028-02-29'],
    ['2026-12', '2026-12-01', '2026-12-31'],
  ])('bounds %s as %s..%s', (month, start, end) => {
    expect(monthBounds(month)).toEqual({ start, end });
  });
  it('maps a date to its month', () => expect(monthOf('2026-10-31')).toBe('2026-10'));
  it('lists the months a range touches, across a year boundary', () => {
    expect(monthsInRange('2026-11-30', '2027-01-03')).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(monthsInRange('2026-10-26', '2026-11-01')).toEqual(['2026-10', '2026-11']);
    expect(monthsInRange('2026-10-19', '2026-10-25')).toEqual(['2026-10']);
  });
  it('labels a month in English', () => expect(monthLabel('2026-10')).toBe('October 2026'));
  it.each(['2026-13', '2026-00', '2026-1', '2026-10-01', '26-10'])('rejects month %s', (m) => expect(isMonth(m)).toBe(false));
});

describe('date-only round trip', () => {
  it('is stable regardless of the machine timezone', () => {
    expect(dbToDateOnly(dateOnlyToDb('2026-10-31'))).toBe('2026-10-31');
  });
  it('counts days between dates', () => {
    expect(daysBetween('2026-11-01', '2026-11-30')).toBe(29);
  });
});
