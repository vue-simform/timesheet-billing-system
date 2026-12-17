import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { loginAs, USERS } from './helpers';

const app = createApp();

/**
 * Period lock: the core feature. NEVER skip, weaken or delete these tests (CLAUDE.md, .claude/rules/testing.md).
 *
 * Uses elena@example.com (team B, Comet Data Platform) and the months March–May 2027, which no other test file
 * touches. October 2026 (seed) is never locked here: dbConstraints.test.ts inserts rows into it.
 * The describes tell one story in order (Vitest runs a file's tests sequentially).
 */
const MARCH = '2027-03';
const APRIL = '2027-04'; // race: lock vs an in-flight entry write
const MAY = '2027-05'; // race: concurrent API calls

let elena: string;
let dev: string;
let managerB: string;
let finance: string;
let elenaId: string;
let comet: { id: string; tasks: { id: string; name: string }[] };

const task = (name: string) => comet.tasks.find((t) => t.name === name)!.id;

const createEntry = (workDate: string, hours = 4, taskName = 'Development') =>
  request(app)
    .post('/api/entries')
    .set('Cookie', elena)
    .send({ projectId: comet.id, taskId: task(taskName), workDate, hours, billable: true });

async function logHours(workDate: string, hours = 4, taskName = 'Development') {
  const res = await createEntry(workDate, hours, taskName);
  expect(res.status).toBe(201);
  return res.body.data.entry.id as string;
}

const lockMonth = (month: string, cookie = finance) => request(app).post('/api/locks').set('Cookie', cookie).send({ month });

async function lockAudit(lockId: string) {
  return prisma.auditLog.findMany({
    where: { entityType: 'LockedPeriod', entityId: lockId },
    orderBy: { createdAt: 'asc' },
    select: { action: true, actorId: true, before: true, after: true },
  });
}

// Waits until a session is blocked on THIS month's period-lock key (the lock routine waiting for an in-flight
// write). Other test files take per-user advisory locks in parallel, so the key is matched exactly.
// pg_locks shows the two int4 keys as oids (unsigned), hence the mask.
async function waitForMonthLockWaiter(monthStart: string) {
  for (let i = 0; i < 100; i++) {
    const [{ waiting }] = await prisma.$queryRaw<{ waiting: bigint }[]>`
      SELECT COUNT(*) AS waiting FROM pg_locks
      WHERE locktype = 'advisory' AND NOT granted AND objsubid = 2
        AND classid::bigint = (hashtext('period_lock')::bigint & 4294967295)
        AND objid::bigint = (period_lock_key(${monthStart}::date)::bigint & 4294967295)`;
    if (Number(waiting) > 0) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('nobody ever waited on the month lock');
}

beforeAll(async () => {
  [elena, dev, managerB, finance] = await Promise.all([
    loginAs(app, 'elena@example.com'),
    loginAs(app, USERS.contributorB),
    loginAs(app, USERS.managerB),
    loginAs(app, USERS.finance),
  ]);
  elenaId = (await prisma.user.findUniqueOrThrow({ where: { email: 'elena@example.com' }, select: { id: true } })).id;
  comet = await prisma.project.findFirstOrThrow({
    where: { name: 'Comet Data Platform' },
    select: { id: true, tasks: { select: { id: true, name: true } } },
  });
});

describe('access to the lock routes', () => {
  const someId = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

  it.each([
    ['contributor', () => elena],
    ['manager', () => managerB],
  ])('returns 403 for a %s on every lock route', async (_label, cookie) => {
    const c = cookie();
    expect((await request(app).get('/api/locks?year=2027').set('Cookie', c)).status).toBe(403);
    expect((await request(app).get(`/api/locks/pending?month=${MARCH}`).set('Cookie', c)).status).toBe(403);
    expect((await lockMonth(MARCH, c)).status).toBe(403);
    expect((await request(app).post(`/api/locks/${someId}/unlock`).set('Cookie', c).send({ reason: 'Because' })).status).toBe(403);
    expect(await prisma.lockedPeriod.count({ where: { periodStart: new Date('2027-03-01') } })).toBe(0);
  });

  it.each([
    ['month 13', { month: '2027-13' }],
    ['a one-digit month', { month: '2027-3' }],
    ['a full date', { month: '2027-03-01' }],
    ['a missing month', {}],
    ['an unknown field', { month: MARCH, lockedById: someId }],
  ])('returns 400 when locking with %s', async (_label, body) => {
    expect((await request(app).post('/api/locks').set('Cookie', finance).send(body)).status).toBe(400);
  });

  it.each([
    ['a missing year', ''],
    ['a non-numeric year', '?year=abc'],
    ['an out-of-range year', '?year=1999'],
    ['an unknown param', '?year=2027&userId=x'],
  ])('returns 400 when listing with %s', async (_label, qs) => {
    expect((await request(app).get(`/api/locks${qs}`).set('Cookie', finance)).status).toBe(400);
  });

  it('returns 404 when unlocking an unknown lock, and 400 for a malformed id or reason', async () => {
    expect((await request(app).post(`/api/locks/${randomUUID()}/unlock`).set('Cookie', finance).send({ reason: 'Because' })).status).toBe(404);
    expect((await request(app).post('/api/locks/nope/unlock').set('Cookie', finance).send({ reason: 'Because' })).status).toBe(400);
    expect((await request(app).post(`/api/locks/${someId}/unlock`).set('Cookie', finance).send({ reason: ' x ' })).status).toBe(400);
  });
});

describe('pending weeks', () => {
  it('lists every seeded October week as pending (nothing approved), with hours inside the month', async () => {
    const res = await request(app).get('/api/locks/pending?month=2026-10').set('Cookie', finance);
    expect(res.status).toBe(200);
    // 6 contributors with seeded hours x 2 weeks, 8 h x 5 weekdays each
    expect(res.body.data.pendingTotal).toBe(12);
    expect(res.body.data.pendingWeeks).toHaveLength(12);
    for (const w of res.body.data.pendingWeeks) {
      expect(w).toMatchObject({ status: 'DRAFT', hoursInMonth: 40 });
      expect(['2026-10-19', '2026-10-26']).toContain(w.weekStart);
    }
  });
});

describe('locking a month', () => {
  let lockId: string;
  let tuesday: string;
  let lastDay: string;
  let aprilEntry: string;

  beforeAll(async () => {
    tuesday = await logHours('2027-03-02', 8);
    await logHours('2027-03-03', 6);
    lastDay = await logHours('2027-03-31', 2);
    aprilEntry = await logHours('2027-04-05', 3, 'Meetings');

    // An approved week is not pending.
    await logHours('2027-03-09', 5);
    const submitted = await request(app).post('/api/submissions').set('Cookie', elena).send({ weekStart: '2027-03-08' });
    expect(submitted.status).toBe(200);
    const approved = await request(app).post(`/api/submissions/${submitted.body.data.submission.id}/approve`).set('Cookie', managerB);
    expect(approved.status).toBe(200);
  });

  it('locks the month, lists the weeks still pending, and writes a LOCK audit row', async () => {
    const res = await lockMonth(MARCH);
    expect(res.status).toBe(201);
    expect(res.body.data.lock).toMatchObject({
      month: MARCH,
      periodStart: '2027-03-01',
      periodEnd: '2027-03-31',
      active: true,
      unlockedAt: null,
      lockedBy: { name: 'Fiona Finance' },
    });
    lockId = res.body.data.lock.id;

    const elenaWeeks = res.body.data.pendingWeeks.filter((w: { user: { name: string } }) => w.user.name === 'Elena Rossi');
    expect(elenaWeeks).toEqual([
      { user: { id: elenaId, name: 'Elena Rossi' }, weekStart: '2027-03-01', status: 'DRAFT', hoursInMonth: 14 },
      // The week of Mar 29 straddles April: only the March hours count.
      { user: { id: elenaId, name: 'Elena Rossi' }, weekStart: '2027-03-29', status: 'DRAFT', hoursInMonth: 2 },
    ]);

    const audit = await lockAudit(lockId);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'LOCK', before: null, after: { month: MARCH, periodStart: '2027-03-01', periodEnd: '2027-03-31' } });
  });

  it('returns 409 for a second lock on the same month, and creates no row', async () => {
    const res = await lockMonth(MARCH);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/March 2027 is already locked/);
    expect(await prisma.lockedPeriod.count({ where: { periodStart: new Date('2027-03-01') } })).toBe(1);
  });

  it('lists the lock for its year', async () => {
    const res = await request(app).get('/api/locks?year=2027').set('Cookie', finance);
    expect(res.status).toBe(200);
    expect(res.body.data.locks.map((l: { id: string }) => l.id)).toContain(lockId);
  });

  it('tells the contributor grid which months are locked', async () => {
    const res = await request(app).get('/api/entries?from=2027-03-29&to=2027-04-04').set('Cookie', elena);
    expect(res.status).toBe(200);
    expect(res.body.data.lockedMonths).toEqual([MARCH]);
    const april = await request(app).get('/api/entries?from=2027-04-05&to=2027-04-11').set('Cookie', elena);
    expect(april.body.data.lockedMonths).toEqual([]);
  });

  describe('through the API', () => {
    let snapshot: unknown;

    beforeAll(async () => {
      snapshot = await prisma.timeEntry.findMany({ where: { userId: elenaId }, orderBy: { id: 'asc' } });
    });

    afterAll(async () => {
      // Nothing in the locked month changed (the April entry stays where it was too).
      expect(await prisma.timeEntry.findMany({ where: { userId: elenaId }, orderBy: { id: 'asc' } })).toEqual(snapshot);
    });

    it('returns 423 when creating an entry in the locked month', async () => {
      const res = await createEntry('2027-03-10', 1, 'Meetings');
      expect(res.status).toBe(423);
      expect(res.body.error).toMatchObject({ code: 'PERIOD_LOCKED', message: expect.stringMatching(/March 2027 is locked/) });
    });

    it('returns 423 when editing an entry in the locked month', async () => {
      const res = await request(app).patch(`/api/entries/${tuesday}`).set('Cookie', elena).send({ hours: 1 });
      expect(res.status).toBe(423);
    });

    it('returns 423 when deleting an entry in the locked month', async () => {
      const res = await request(app).delete(`/api/entries/${tuesday}`).set('Cookie', elena);
      expect(res.status).toBe(423);
    });

    it('returns 423 when moving an entry out of the locked month', async () => {
      const res = await request(app).patch(`/api/entries/${lastDay}`).set('Cookie', elena).send({ workDate: '2027-04-01' });
      expect(res.status).toBe(423);
    });

    it('returns 423 when moving an entry into the locked month', async () => {
      const res = await request(app).patch(`/api/entries/${aprilEntry}`).set('Cookie', elena).send({ workDate: '2027-03-30' });
      expect(res.status).toBe(423);
    });

    it('returns 423 for a wall-clock start that lands in the locked month in the project timezone', async () => {
      // Comet is Asia/Kolkata: 12:00 on Mar 31 in New York (UTC-4) is 21:30 on Mar 31 IST -> March -> locked.
      const res = await request(app).post('/api/entries').set('Cookie', elena).send({
        projectId: comet.id,
        taskId: task('Code Review'),
        hours: 1,
        billable: true,
        startedAt: '2027-03-31T12:00',
        timezone: 'America/New_York',
      });
      expect(res.status).toBe(423);
    });
  });

  describe('through raw SQL (bypassing the API)', () => {
    it('rejects an INSERT with PERIOD_LOCKED', async () => {
      await expect(
        prisma.$executeRaw`INSERT INTO "TimeEntry" (id, "userId", "projectId", "taskId", "workDate", hours, billable, "updatedAt")
          VALUES (gen_random_uuid(), ${elenaId}::uuid, ${comet.id}::uuid, ${task('Meetings')}::uuid, '2027-03-11', 1, true, now())`,
      ).rejects.toThrow(/PERIOD_LOCKED/);
    });

    it('rejects an UPDATE with PERIOD_LOCKED', async () => {
      await expect(prisma.$executeRaw`UPDATE "TimeEntry" SET hours = 1 WHERE id = ${tuesday}::uuid`).rejects.toThrow(/PERIOD_LOCKED/);
    });

    it('rejects a DELETE with PERIOD_LOCKED', async () => {
      await expect(prisma.$executeRaw`DELETE FROM "TimeEntry" WHERE id = ${tuesday}::uuid`).rejects.toThrow(/PERIOD_LOCKED/);
    });

    it('rejects moving an entry out of the locked month with PERIOD_LOCKED', async () => {
      await expect(
        prisma.$executeRaw`UPDATE "TimeEntry" SET "workDate" = '2027-04-02' WHERE id = ${lastDay}::uuid`,
      ).rejects.toThrow(/PERIOD_LOCKED/);
    });

    it('rejects a Prisma model write that skips the entry service', async () => {
      await expect(prisma.timeEntry.update({ where: { id: tuesday }, data: { hours: 2 } })).rejects.toThrow(/PERIOD_LOCKED/);
    });

    // TRUNCATE skips row triggers, so it needs its own guard. The transaction always rolls back: if the guard were
    // ever missing, the test fails without emptying the shared database.
    it('rejects TRUNCATE on TimeEntry', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`TRUNCATE TABLE "TimeEntry"`;
          throw new Error('truncate was allowed');
        }),
      ).rejects.toThrow(/TRUNCATE_FORBIDDEN/);
    });

    it('still allows writes to an unlocked month', async () => {
      const n = await prisma.$executeRaw`UPDATE "TimeEntry" SET note = 'raw ok' WHERE id = ${aprilEntry}::uuid`;
      expect(n).toBe(1);
      await prisma.$executeRaw`UPDATE "TimeEntry" SET note = NULL WHERE id = ${aprilEntry}::uuid`;
    });
  });

  describe('lock history is protected in the database', () => {
    it('rejects a second active lock row for the same month', async () => {
      await expect(
        prisma.lockedPeriod.create({
          data: { periodStart: new Date('2027-03-01'), periodEnd: new Date('2027-03-31'), lockedById: elenaId },
        }),
      ).rejects.toThrow(/PERIOD_ALREADY_LOCKED/);
    });

    it('rejects deleting a lock row', async () => {
      await expect(prisma.$executeRaw`DELETE FROM "LockedPeriod" WHERE id = ${lockId}::uuid`).rejects.toThrow(/LOCK_HISTORY_IMMUTABLE/);
    });

    it('rejects TRUNCATE on LockedPeriod, which would silently unlock every month', async () => {
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`TRUNCATE TABLE "LockedPeriod"`;
          throw new Error('truncate was allowed');
        }),
      ).rejects.toThrow(/TRUNCATE_FORBIDDEN/);
    });

    it('rejects an unlock without all its fields', async () => {
      await expect(
        prisma.$executeRaw`UPDATE "LockedPeriod" SET "unlockedAt" = now() WHERE id = ${lockId}::uuid`,
      ).rejects.toThrow(/LockedPeriod_unlock_fields_check/);
    });
  });

  describe('lock vs submissions', () => {
    it('still lets the manager reopen an approved week that overlaps the locked month, but its days stay locked', async () => {
      const week = await request(app).get('/api/submissions/week?weekStart=2027-03-08').set('Cookie', elena);

      // The review screen is told the week is locked, so the manager can warn before sending it back.
      const review = await request(app).get(`/api/submissions/${week.body.data.submission.id}`).set('Cookie', managerB);
      expect(review.status).toBe(200);
      expect(review.body.data.lockedMonths).toEqual([MARCH]);

      const res = await request(app)
        .post(`/api/submissions/${week.body.data.submission.id}/reject`)
        .set('Cookie', managerB)
        .send({ reason: 'Wrong project on Tuesday' });
      expect(res.status).toBe(200);

      expect((await createEntry('2027-03-12', 1)).status).toBe(423);
    });
  });
});

describe('race: lock vs an in-flight entry write', () => {
  it('makes the lock wait for the open write, and no write commits after the lock', async () => {
    const entryId = await logHours('2027-04-06', 3);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => (markStarted = resolve));

    // Transaction A: writes an April entry (the trigger takes the shared month lock), then stays open.
    const txA = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`UPDATE "TimeEntry" SET hours = 7 WHERE id = ${entryId}::uuid`;
        markStarted();
        await gate;
      },
      { timeout: 10_000 },
    );
    await started;

    // Finance locks April while A is still open: the lock must block.
    let lockSettled = false;
    const lockReq = lockMonth(APRIL).then((res) => {
      lockSettled = true;
      return res;
    });
    await waitForMonthLockWaiter('2027-04-01');
    expect(lockSettled).toBe(false);

    release();
    await txA;
    const lockRes = await lockReq;
    expect(lockRes.status).toBe(201);

    // A's write committed before the lock; any write from now on is refused by the database.
    expect(Number((await prisma.timeEntry.findUniqueOrThrow({ where: { id: entryId } })).hours)).toBe(7);
    await expect(prisma.$executeRaw`UPDATE "TimeEntry" SET hours = 1 WHERE id = ${entryId}::uuid`).rejects.toThrow(/PERIOD_LOCKED/);
    expect((await request(app).patch(`/api/entries/${entryId}`).set('Cookie', elena).send({ hours: 2 })).status).toBe(423);
  });

  it('gives a consistent result when an entry save and a lock race through the API', async () => {
    const [entryRes, lockRes] = await Promise.all([createEntry('2027-05-04', 2), lockMonth(MAY)]);
    expect(lockRes.status).toBe(201);

    const saved = await prisma.timeEntry.count({ where: { userId: elenaId, workDate: new Date('2027-05-04') } });
    // Either the save committed before the lock (201, row exists) or it was refused (423, no row).
    expect([
      { status: 201, saved: 1 },
      { status: 423, saved: 0 },
    ]).toContainEqual({ status: entryRes.status, saved });
  });
});

describe('unlock and relock (stretch)', () => {
  let firstLockId: string;
  let entryId: string;

  beforeAll(async () => {
    const res = await request(app).get('/api/locks?year=2027').set('Cookie', finance);
    firstLockId = res.body.data.locks.find((l: { month: string; active: boolean }) => l.month === MARCH && l.active).id;
    entryId = (await prisma.timeEntry.findFirstOrThrow({ where: { userId: elenaId, workDate: new Date('2027-03-02') } })).id;
  });

  it('returns 403 when a contributor unlocks', async () => {
    const res = await request(app).post(`/api/locks/${firstLockId}/unlock`).set('Cookie', dev).send({ reason: 'Please' });
    expect(res.status).toBe(403);
  });

  it('unlocks with a reason, writes an UNLOCK audit row, and writes succeed again', async () => {
    const res = await request(app)
      .post(`/api/locks/${firstLockId}/unlock`)
      .set('Cookie', finance)
      .send({ reason: '  Client asked for a correction  ' });
    expect(res.status).toBe(200);
    expect(res.body.data.lock).toMatchObject({
      active: false,
      unlockReason: 'Client asked for a correction',
      unlockedBy: { name: 'Fiona Finance' },
    });

    const audit = await lockAudit(firstLockId);
    expect(audit.map((a) => a.action)).toEqual(['LOCK', 'UNLOCK']);
    expect(audit[1].after).toMatchObject({ active: false, reason: 'Client asked for a correction' });

    expect((await request(app).patch(`/api/entries/${entryId}`).set('Cookie', elena).send({ hours: 7.5 })).status).toBe(200);
  });

  it('returns 409 when unlocking the same lock twice', async () => {
    const res = await request(app).post(`/api/locks/${firstLockId}/unlock`).set('Cookie', finance).send({ reason: 'Again' });
    expect(res.status).toBe(409);
  });

  it('relocks as a NEW row with a RELOCK audit event that references the previous lock', async () => {
    const res = await lockMonth(MARCH);
    expect(res.status).toBe(201);
    const newId = res.body.data.lock.id;
    expect(newId).not.toBe(firstLockId);

    const audit = await lockAudit(newId);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'RELOCK',
      before: { previousLockId: firstLockId, unlockReason: 'Client asked for a correction' },
      after: { month: MARCH },
    });

    const list = await request(app).get('/api/locks?year=2027').set('Cookie', finance);
    const march = list.body.data.locks.filter((l: { month: string }) => l.month === MARCH);
    expect(march.map((l: { id: string; active: boolean }) => [l.id, l.active])).toEqual([
      [firstLockId, false],
      [newId, true],
    ]);

    expect((await request(app).patch(`/api/entries/${entryId}`).set('Cookie', elena).send({ hours: 7 })).status).toBe(423);
  });
});
