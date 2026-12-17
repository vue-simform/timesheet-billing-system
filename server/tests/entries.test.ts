import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { lockUserDays } from '../src/services/advisoryLocks';
import { loginAs, USERS } from './helpers';

const app = createApp();

// Each test uses its own dates in December 2026 (outside the seeded Oct 19–30 range) so tests never collide.
let asha: string;
let ben: string;
let dev: string;
let managerA: string;

let atlas: { id: string; tasks: { id: string; name: string }[] };
let beacon: { id: string; tasks: { id: string; name: string }[] };
let comet: { id: string; tasks: { id: string; name: string }[] };

const task = (p: typeof atlas, name: string) => p.tasks.find((t) => t.name === name)!.id;

function entryBody(overrides: Record<string, unknown> = {}) {
  return { projectId: atlas.id, taskId: task(atlas, 'Development'), hours: 4, billable: true, ...overrides };
}

async function ashaEntryCount() {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: USERS.contributorA }, select: { id: true } });
  return prisma.timeEntry.count({ where: { userId: user.id } });
}

beforeAll(async () => {
  [asha, ben, dev, managerA] = await Promise.all([
    loginAs(app, USERS.contributorA),
    loginAs(app, 'ben@example.com'),
    loginAs(app, USERS.contributorB),
    loginAs(app, USERS.managerA),
  ]);
  const projects = await prisma.project.findMany({ select: { id: true, name: true, tasks: { select: { id: true, name: true } } } });
  const byName = (n: string) => projects.find((p) => p.name === n)!;
  atlas = byName('Atlas Billing Portal');
  beacon = byName('Beacon Mobile App');
  comet = byName('Comet Data Platform');
});

describe('GET /api/projects', () => {
  it("returns only the contributor's team projects, with tasks", async () => {
    const res = await request(app).get('/api/projects').set('Cookie', asha);
    expect(res.status).toBe(200);
    const names = res.body.data.projects.map((p: { name: string }) => p.name);
    expect(names).toEqual(['Atlas Billing Portal', 'Beacon Mobile App']);
    expect(res.body.data.projects[0].tasks).toHaveLength(3);
    expect(res.body.data.projects[0].budgetHours).toBeUndefined();
  });

  it('returns 401 without a cookie', async () => {
    expect((await request(app).get('/api/projects')).status).toBe(401);
  });
});

describe('POST /api/entries', () => {
  it('creates an entry and returns it with no warnings', async () => {
    const res = await request(app).post('/api/entries').set('Cookie', asha).send(entryBody({ workDate: '2026-12-01', note: '  API work  ' }));

    expect(res.status).toBe(201);
    expect(res.body.data.entry).toMatchObject({ workDate: '2026-12-01', hours: 4, billable: true, note: 'API work' });
    expect(res.body.data.warnings).toEqual([]);
    expect(res.body.data.entry.userId).toBeUndefined();
  });

  it('puts 06:00 Nov 18 IST on Nov 17 for the New York project', async () => {
    const res = await request(app)
      .post('/api/entries')
      .set('Cookie', asha)
      .send(entryBody({ startedAt: '2026-11-18T06:00', timezone: 'Asia/Kolkata', hours: 1 }));

    expect(res.status).toBe(201);
    expect(res.body.data.entry.workDate).toBe('2026-11-17');
  });

  describe('rejects bad input with 400 and writes nothing', () => {
    it.each([
      ['negative hours', { hours: -2 }],
      ['zero hours', { hours: 0 }],
      ['25 hours', { hours: 25 }],
      ['non-quarter hours', { hours: 1.1 }],
      ['hours as a string', { hours: '4' }],
      ['Feb 30', { workDate: '2026-02-30' }],
      ['badly formatted date', { workDate: '12/02/2026' }],
      ['missing billable', { billable: undefined }],
      ['billable as a string', { billable: 'yes' }],
      ['non-UUID project', { projectId: 'abc' }],
      ['unknown field (userId)', { userId: randomUUID() }],
      ['both workDate and startedAt', { startedAt: '2026-12-02T09:00', timezone: 'Asia/Kolkata' }],
      ['startedAt without timezone', { workDate: undefined, startedAt: '2026-12-02T09:00' }],
      ['unknown timezone', { workDate: undefined, startedAt: '2026-12-02T09:00', timezone: 'Mars/Base' }],
      ['no date at all', { workDate: undefined }],
      ['note over 500 chars', { note: 'x'.repeat(501) }],
    ])('%s', async (_label, overrides) => {
      const before = await ashaEntryCount();
      const res = await request(app).post('/api/entries').set('Cookie', asha).send(entryBody({ workDate: '2026-12-02', ...overrides }));
      expect(res.status).toBe(400);
      expect(await ashaEntryCount()).toBe(before);
    });
  });

  it('returns 404 for a project that does not exist', async () => {
    const before = await ashaEntryCount();
    const res = await request(app)
      .post('/api/entries')
      .set('Cookie', asha)
      .send(entryBody({ projectId: randomUUID(), workDate: '2026-12-02' }));
    expect(res.status).toBe(404);
    expect(await ashaEntryCount()).toBe(before);
  });

  it("returns 404 for another team's project", async () => {
    const res = await request(app)
      .post('/api/entries')
      .set('Cookie', asha)
      .send(entryBody({ projectId: comet.id, taskId: task(comet, 'Development'), workDate: '2026-12-02' }));
    expect(res.status).toBe(404);
  });

  it('returns 400 for a task from a different project', async () => {
    const before = await ashaEntryCount();
    const res = await request(app)
      .post('/api/entries')
      .set('Cookie', asha)
      .send(entryBody({ taskId: task(beacon, 'Development'), workDate: '2026-12-02' }));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/does not belong/);
    expect(await ashaEntryCount()).toBe(before);
  });

  it('returns 409 for a second entry on the same task and day', async () => {
    const body = entryBody({ workDate: '2026-12-03' });
    expect((await request(app).post('/api/entries').set('Cookie', asha).send(body)).status).toBe(201);
    const dup = await request(app).post('/api/entries').set('Cookie', asha).send(body);
    expect(dup.status).toBe(409);
  });

  it('returns 403 for a manager', async () => {
    const res = await request(app).post('/api/entries').set('Cookie', managerA).send(entryBody({ workDate: '2026-12-02' }));
    expect(res.status).toBe(403);
  });
});

describe('plausibility rules', () => {
  it('warns above 12 h in a day', async () => {
    const res = await request(app).post('/api/entries').set('Cookie', ben).send(entryBody({ workDate: '2026-12-07', hours: 13 }));
    expect(res.status).toBe(201);
    expect(res.body.data.warnings).toEqual([expect.objectContaining({ code: 'DAY_OVER_12H', totalHours: 13 })]);
  });

  it('warns above 60 h in a week (Mon–Sun)', async () => {
    // Week of Mon Dec 14: 11 h × 5 days = 55 h, then 6 h on Saturday = 61 h.
    for (const day of ['14', '15', '16', '17', '18']) {
      const r = await request(app).post('/api/entries').set('Cookie', ben).send(entryBody({ workDate: `2026-12-${day}`, hours: 11 }));
      expect(r.body.data.warnings).toEqual([]);
    }
    const res = await request(app).post('/api/entries').set('Cookie', ben).send(entryBody({ workDate: '2026-12-19', hours: 6 }));
    expect(res.body.data.warnings).toEqual([expect.objectContaining({ code: 'WEEK_OVER_60H', totalHours: 61, date: '2026-12-14' })]);
  });

  it('rejects a day total above 24 h and keeps the earlier entry', async () => {
    const first = await request(app).post('/api/entries').set('Cookie', ben).send(entryBody({ workDate: '2026-12-08', hours: 13 }));
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/entries')
      .set('Cookie', ben)
      .send(entryBody({ taskId: task(atlas, 'Code Review'), workDate: '2026-12-08', hours: 12 }));
    expect(second.status).toBe(400);
    expect(second.body.error.message).toMatch(/cannot exceed 24/);

    const day = await request(app).get('/api/entries?from=2026-12-08&to=2026-12-08').set('Cookie', ben);
    expect(day.body.data.entries).toHaveLength(1);
  });

  it('lets only one of two concurrent 13 h saves on the same day succeed', async () => {
    const [a, b] = await Promise.all([
      request(app).post('/api/entries').set('Cookie', ben).send(entryBody({ workDate: '2026-12-09', hours: 13 })),
      request(app)
        .post('/api/entries')
        .set('Cookie', ben)
        .send(entryBody({ taskId: task(atlas, 'Code Review'), workDate: '2026-12-09', hours: 13 })),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 400]);
  });
});

describe('GET /api/entries', () => {
  it('lists only my entries in the range', async () => {
    const res = await request(app).get('/api/entries?from=2026-10-19&to=2026-10-25').set('Cookie', asha);
    expect(res.status).toBe(200);
    expect(res.body.data.entries).toHaveLength(10); // seed: 5 weekdays × 2 entries
    const total = res.body.data.entries.reduce((sum: number, e: { hours: number }) => sum + e.hours, 0);
    expect(total).toBe(40);
  });

  it.each([
    ['missing range', ''],
    ['to before from', '?from=2026-10-25&to=2026-10-19'],
    ['range over 93 days', '?from=2026-01-01&to=2026-06-01'],
    ['invalid date', '?from=2026-02-30&to=2026-03-01'],
    ['unknown param', '?from=2026-10-19&to=2026-10-25&userId=x'],
  ])('returns 400 for %s', async (_label, qs) => {
    expect((await request(app).get(`/api/entries${qs}`).set('Cookie', asha)).status).toBe(400);
  });
});

describe("another contributor's entry", () => {
  let entryId: string;

  beforeAll(async () => {
    const res = await request(app).post('/api/entries').set('Cookie', asha).send(entryBody({ workDate: '2026-12-10', hours: 2 }));
    entryId = res.body.data.entry.id;
  });

  it('returns 404 when contributor B reads A\'s entry', async () => {
    expect((await request(app).get(`/api/entries/${entryId}`).set('Cookie', dev)).status).toBe(404);
  });

  it('returns 404 when contributor B edits A\'s entry, and leaves it unchanged', async () => {
    const res = await request(app).patch(`/api/entries/${entryId}`).set('Cookie', dev).send({ hours: 8 });
    expect(res.status).toBe(404);
    const own = await request(app).get(`/api/entries/${entryId}`).set('Cookie', asha);
    expect(own.body.data.entry.hours).toBe(2);
  });

  it('returns 404 when contributor B deletes A\'s entry, and it still exists', async () => {
    expect((await request(app).delete(`/api/entries/${entryId}`).set('Cookie', dev)).status).toBe(404);
    expect((await request(app).get(`/api/entries/${entryId}`).set('Cookie', asha)).status).toBe(200);
  });

  it('returns 400 for a malformed id', async () => {
    expect((await request(app).get('/api/entries/not-a-uuid').set('Cookie', asha)).status).toBe(400);
  });
});

describe('PATCH and DELETE /api/entries/:id', () => {
  let entryId: string;

  beforeAll(async () => {
    const res = await request(app).post('/api/entries').set('Cookie', asha).send(entryBody({ workDate: '2026-12-21', hours: 3 }));
    entryId = res.body.data.entry.id;
  });

  it('updates hours, billable and note', async () => {
    const res = await request(app)
      .patch(`/api/entries/${entryId}`)
      .set('Cookie', asha)
      .send({ hours: 5.5, billable: false, note: 'Pairing' });
    expect(res.status).toBe(200);
    expect(res.body.data.entry).toMatchObject({ hours: 5.5, billable: false, note: 'Pairing', workDate: '2026-12-21' });
  });

  it('moves the entry to another day and project task', async () => {
    const res = await request(app)
      .patch(`/api/entries/${entryId}`)
      .set('Cookie', asha)
      .send({ projectId: beacon.id, taskId: task(beacon, 'Code Review'), workDate: '2026-12-22' });
    expect(res.status).toBe(200);
    expect(res.body.data.entry).toMatchObject({ projectId: beacon.id, workDate: '2026-12-22' });
  });

  it('requires taskId when changing project', async () => {
    const res = await request(app).patch(`/api/entries/${entryId}`).set('Cookie', asha).send({ projectId: atlas.id });
    expect(res.status).toBe(400);
  });

  it('rejects an empty update', async () => {
    expect((await request(app).patch(`/api/entries/${entryId}`).set('Cookie', asha).send({})).status).toBe(400);
  });

  it('deletes the entry', async () => {
    expect((await request(app).delete(`/api/entries/${entryId}`).set('Cookie', asha)).status).toBe(204);
    expect((await request(app).get(`/api/entries/${entryId}`).set('Cookie', asha)).status).toBe(404);
  });
});

/**
 * Two writes to the same entry at once. The first is a transaction held open by the test: like the entry service, it
 * holds the day lock and has moved the entry to another date. The second goes through the API and must act on
 * the moved entry, not on what it looked like before the first one committed.
 * Uses ben@example.com in June 2027, which no other test touches.
 */
describe('simultaneous changes to one entry', () => {
  const OLD_DAY = '2027-06-01';
  const NEW_DAY = '2027-06-09';
  const NEW_WEEK = '2027-06-07';
  let benId: string;
  let managerAId: string;
  let entryId: string;

  async function cleanUp() {
    await prisma.timeEntry.deleteMany({
      where: { userId: benId, workDate: { gte: new Date('2027-06-01'), lte: new Date('2027-06-30') } },
    });
    await prisma.weeklySubmission.deleteMany({ where: { userId: benId, weekStart: new Date(NEW_WEEK) } });
  }

  beforeAll(async () => {
    const idOf = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } })).id;
    [benId, managerAId] = await Promise.all([idOf('ben@example.com'), idOf(USERS.managerA)]);
  });

  beforeEach(async () => {
    const res = await request(app).post('/api/entries').set('Cookie', ben).send(entryBody({ workDate: OLD_DAY, hours: 3 }));
    expect(res.status).toBe(201);
    entryId = res.body.data.entry.id;
  });

  afterEach(cleanUp);

  async function waitUntilBlockedBy(pid: number) {
    for (let i = 0; i < 200; i++) {
      const [{ blocked }] = await prisma.$queryRaw<{ blocked: bigint }[]>`
        SELECT COUNT(*) AS blocked FROM pg_stat_activity
        WHERE datname = current_database() AND ${pid}::int = ANY(pg_blocking_pids(pid))`;
      if (Number(blocked) > 0) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('the second write never waited for the first');
  }

  // Moves the entry in an open transaction, starts `second`, and commits once `second` is waiting.
  async function whileEntryIsBeingMoved(second: () => request.Test, approveNewWeek = false) {
    let response!: Promise<request.Response>;
    await prisma.$transaction(
      async (tx) => {
        const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        await lockUserDays(tx, benId, [OLD_DAY, NEW_DAY]);
        await tx.timeEntry.update({ where: { id: entryId }, data: { workDate: new Date(NEW_DAY) } });
        if (approveNewWeek) {
          const at = new Date('2027-06-10T09:00:00Z');
          await tx.weeklySubmission.create({
            data: { userId: benId, weekStart: new Date(NEW_WEEK), status: 'APPROVED', submittedAt: at, decidedAt: at, decidedById: managerAId },
          });
        }
        response = second().then((res) => res); // .then() is what sends a supertest request
        await waitUntilBlockedBy(pid);
      },
      { timeout: 10_000 },
    );
    return response;
  }

  const stored = () => prisma.timeEntry.findUnique({ where: { id: entryId }, select: { workDate: true, hours: true } });

  it('keeps a date change when a second edit only changes the hours', async () => {
    const res = await whileEntryIsBeingMoved(() => request(app).patch(`/api/entries/${entryId}`).set('Cookie', ben).send({ hours: 5 }));
    expect(res.status).toBe(200);
    expect(res.body.data.entry).toMatchObject({ workDate: NEW_DAY, hours: 5 });
  });

  it('returns 409 for an edit when the entry has just moved into an approved week', async () => {
    const res = await whileEntryIsBeingMoved(
      () => request(app).patch(`/api/entries/${entryId}`).set('Cookie', ben).send({ hours: 5 }),
      true,
    );
    expect(res.status).toBe(409);
    expect(await stored()).toMatchObject({ workDate: new Date(NEW_DAY) });
    expect(Number((await stored())!.hours)).toBe(3);
  });

  it('returns 409 for a delete when the entry has just moved into an approved week', async () => {
    const res = await whileEntryIsBeingMoved(() => request(app).delete(`/api/entries/${entryId}`).set('Cookie', ben), true);
    expect(res.status).toBe(409);
    expect(await stored()).not.toBeNull();
  });
});
