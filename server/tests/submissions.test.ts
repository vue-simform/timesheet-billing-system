import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { loginAs, USERS } from './helpers';

const app = createApp();

/**
 * Weekly submit / approve / reject / audit. Uses chloe@example.com and weeks in Jan–Feb 2027, which no other
 * test file touches. The describes below tell one story in order (Vitest runs a file's tests sequentially).
 */
const W_MAIN = '2027-01-04'; // the week that goes through the whole lifecycle
const W_EMPTY = '2027-01-11'; // never has entries
const W_OTHER = '2027-01-18'; // a neighbouring week, for moving entries in/out of the main week
const W_RACE_SUBMIT = '2027-01-25';
const W_RACE_APPROVE = '2027-02-01';

let chloe: string;
let dev: string;
let managerA: string;
let managerB: string;
let finance: string;
let atlas: { id: string; tasks: { id: string; name: string }[] };

const task = (name: string) => atlas.tasks.find((t) => t.name === name)!.id;

async function logHours(cookie: string, workDate: string, hours: number, taskName = 'Development') {
  const res = await request(app)
    .post('/api/entries')
    .set('Cookie', cookie)
    .send({ projectId: atlas.id, taskId: task(taskName), workDate, hours, billable: true });
  expect(res.status).toBe(201);
  return res.body.data.entry.id as string;
}

async function weekStatus(weekStart: string) {
  const res = await request(app).get(`/api/submissions/week?weekStart=${weekStart}`).set('Cookie', chloe);
  expect(res.status).toBe(200);
  return res.body.data.submission;
}

const submit = (weekStart: string, cookie = chloe) =>
  request(app).post('/api/submissions').set('Cookie', cookie).send({ weekStart });

async function auditActions(submissionId: string) {
  const rows = await prisma.auditLog.findMany({
    where: { entityType: 'WeeklySubmission', entityId: submissionId },
    orderBy: { createdAt: 'asc' },
    select: { action: true },
  });
  return rows.map((r) => r.action);
}

beforeAll(async () => {
  [chloe, dev, managerA, managerB, finance] = await Promise.all([
    loginAs(app, 'chloe@example.com'),
    loginAs(app, USERS.contributorB),
    loginAs(app, USERS.managerA),
    loginAs(app, USERS.managerB),
    loginAs(app, USERS.finance),
  ]);
  atlas = await prisma.project.findFirstOrThrow({
    where: { name: 'Atlas Billing Portal' },
    select: { id: true, tasks: { select: { id: true, name: true } } },
  });
});

describe('GET /api/submissions/week', () => {
  it('reports a never-submitted week as a virtual DRAFT', async () => {
    expect(await weekStatus(W_EMPTY)).toMatchObject({ id: null, weekStart: W_EMPTY, status: 'DRAFT', reason: null });
  });

  it.each([
    ['a non-Monday weekStart', '?weekStart=2027-01-05'],
    ['an impossible date', '?weekStart=2027-02-30'],
    ['a missing weekStart', ''],
    ['an unknown param', `?weekStart=${W_EMPTY}&userId=x`],
  ])('returns 400 for %s', async (_label, qs) => {
    expect((await request(app).get(`/api/submissions/week${qs}`).set('Cookie', chloe)).status).toBe(400);
  });

  it('returns 403 for a manager', async () => {
    expect((await request(app).get(`/api/submissions/week?weekStart=${W_EMPTY}`).set('Cookie', managerA)).status).toBe(403);
  });
});

describe('POST /api/submissions (submit a week)', () => {
  it('returns 400 for a week with no hours, and creates nothing', async () => {
    const res = await submit(W_EMPTY);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/no hours/);
    expect((await weekStatus(W_EMPTY)).id).toBeNull();
  });

  it.each([
    ['a non-Monday weekStart', { weekStart: '2027-01-06' }],
    ['an unknown field (status)', { weekStart: W_MAIN, status: 'APPROVED' }],
    ['a missing body', undefined],
  ])('returns 400 for %s', async (_label, body) => {
    const res = await request(app).post('/api/submissions').set('Cookie', chloe).send(body as object);
    expect(res.status).toBe(400);
  });

  it.each([['manager', () => managerA], ['finance', () => finance]])('returns 403 for %s', async (_label, cookie) => {
    expect((await submit(W_MAIN, cookie())).status).toBe(403);
  });

  it('submits the week and writes a SUBMIT audit row with the totals', async () => {
    await logHours(chloe, '2027-01-04', 8);
    await logHours(chloe, '2027-01-05', 6);

    const res = await submit(W_MAIN);
    expect(res.status).toBe(200);
    expect(res.body.data.submission).toMatchObject({ weekStart: W_MAIN, status: 'SUBMITTED', reason: null, decidedBy: null });
    expect(res.body.data.submission.submittedAt).toEqual(expect.any(String));

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: res.body.data.submission.id, action: 'SUBMIT' } });
    expect(audit.after).toEqual({ status: 'SUBMITTED', entryCount: 2, totalHours: 14 });
    expect(audit.before).toBeNull();
  });

  it('returns 409 when the week is already submitted', async () => {
    expect((await submit(W_MAIN)).status).toBe(409);
  });
});

describe('manager review', () => {
  let id: string;

  beforeAll(async () => {
    id = (await weekStatus(W_MAIN)).id;
  });

  it("lists the team's pending weeks with exact hour totals", async () => {
    const res = await request(app).get('/api/submissions').set('Cookie', managerA);
    expect(res.status).toBe(200);
    const row = res.body.data.submissions.find((s: { id: string }) => s.id === id);
    expect(row).toMatchObject({
      weekStart: W_MAIN,
      status: 'SUBMITTED',
      user: { name: 'Chloe Martin' },
      totalHours: 14,
      billableHours: 14,
    });
  });

  it("does not show team A's weeks to manager B", async () => {
    const res = await request(app).get('/api/submissions').set('Cookie', managerB);
    expect(res.status).toBe(200);
    expect(res.body.data.submissions.map((s: { id: string }) => s.id)).not.toContain(id);
  });

  it.each([
    ['status=DRAFT', '?status=DRAFT'],
    ['limit over 100', '?limit=101'],
    ['limit 0', '?limit=0'],
    ['unknown param', '?managerId=x'],
  ])('returns 400 for %s', async (_label, qs) => {
    expect((await request(app).get(`/api/submissions${qs}`).set('Cookie', managerA)).status).toBe(400);
  });

  it('returns 403 when a contributor lists team submissions', async () => {
    expect((await request(app).get('/api/submissions').set('Cookie', chloe)).status).toBe(403);
  });

  it('shows the owner and their manager the week with entries and audit trail', async () => {
    for (const cookie of [chloe, managerA]) {
      const res = await request(app).get(`/api/submissions/${id}`).set('Cookie', cookie);
      expect(res.status).toBe(200);
      expect(res.body.data.submission).toMatchObject({ id, status: 'SUBMITTED', user: { name: 'Chloe Martin' } });
      expect(res.body.data.entries).toHaveLength(2);
      expect(res.body.data.entries[0]).toMatchObject({ workDate: '2027-01-04', hours: 8, project: { name: 'Atlas Billing Portal' } });
      expect(res.body.data.audit.map((a: { action: string }) => a.action)).toEqual(['SUBMIT']);
      expect(res.body.data.audit[0].actor.name).toBe('Chloe Martin');
      expect(res.body.data.lockedMonths).toEqual([]);
    }
  });

  it.each([
    ['another contributor', () => dev],
    ["another team's manager", () => managerB],
  ])('returns 404 when %s reads the week', async (_label, cookie) => {
    expect((await request(app).get(`/api/submissions/${id}`).set('Cookie', cookie())).status).toBe(404);
  });

  it('returns 403 for finance, 404 for an unknown id and 400 for a malformed id', async () => {
    expect((await request(app).get(`/api/submissions/${id}`).set('Cookie', finance)).status).toBe(403);
    expect((await request(app).get(`/api/submissions/${randomUUID()}`).set('Cookie', managerA)).status).toBe(404);
    expect((await request(app).get('/api/submissions/nope').set('Cookie', managerA)).status).toBe(400);
  });

  it('returns 403 when a contributor approves, and 403 when another manager approves', async () => {
    expect((await request(app).post(`/api/submissions/${id}/approve`).set('Cookie', chloe)).status).toBe(403);
    expect((await request(app).post(`/api/submissions/${id}/approve`).set('Cookie', managerB)).status).toBe(403);
    expect((await request(app).post(`/api/submissions/${id}/reject`).set('Cookie', managerB).send({ reason: 'Not mine' })).status).toBe(403);
    expect((await weekStatus(W_MAIN)).status).toBe('SUBMITTED');
  });

  it('returns 404 when approving an unknown submission', async () => {
    expect((await request(app).post(`/api/submissions/${randomUUID()}/approve`).set('Cookie', managerA)).status).toBe(404);
  });
});

describe('editing a submitted week', () => {
  let id: string;
  let entryId: string;

  beforeAll(async () => {
    id = (await weekStatus(W_MAIN)).id;
  });

  it('moves the week back to DRAFT on a new entry and audits it with the entry', async () => {
    entryId = await logHours(chloe, '2027-01-06', 2, 'Code Review');
    expect((await weekStatus(W_MAIN)).status).toBe('DRAFT');

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: id, action: 'ENTRY_EDIT_AFTER_SUBMIT' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.before).toMatchObject({ status: 'SUBMITTED', entry: null });
    expect(audit.after).toMatchObject({ status: 'DRAFT', entry: { id: entryId, hours: 2, workDate: '2027-01-06' } });
  });

  it('returns 409 when the manager approves a week that went back to draft', async () => {
    const res = await request(app).post(`/api/submissions/${id}/approve`).set('Cookie', managerA);
    expect(res.status).toBe(409);
  });

  it('moves the week back to DRAFT on an edit, with before and after in the audit row', async () => {
    expect((await submit(W_MAIN)).status).toBe(200);
    expect((await request(app).patch(`/api/entries/${entryId}`).set('Cookie', chloe).send({ hours: 3 })).status).toBe(200);
    expect((await weekStatus(W_MAIN)).status).toBe('DRAFT');

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: id, action: 'ENTRY_EDIT_AFTER_SUBMIT' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.before).toMatchObject({ entry: { id: entryId, hours: 2 } });
    expect(audit.after).toMatchObject({ entry: { id: entryId, hours: 3 } });
  });

  it('moves the week back to DRAFT on a delete', async () => {
    expect((await submit(W_MAIN)).status).toBe(200);
    expect((await request(app).delete(`/api/entries/${entryId}`).set('Cookie', chloe)).status).toBe(204);
    expect((await weekStatus(W_MAIN)).status).toBe('DRAFT');

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: id, action: 'ENTRY_EDIT_AFTER_SUBMIT' },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.after).toMatchObject({ status: 'DRAFT', entry: null });
  });

  it('resubmits after the edits', async () => {
    const res = await submit(W_MAIN);
    expect(res.status).toBe(200);
    expect(res.body.data.submission.status).toBe('SUBMITTED');
  });
});

describe('approved week', () => {
  let id: string;
  let entryIds: string[];
  let otherWeekEntry: string;

  beforeAll(async () => {
    id = (await weekStatus(W_MAIN)).id;
    const res = await request(app).get(`/api/entries?from=${W_MAIN}&to=2027-01-10`).set('Cookie', chloe);
    entryIds = res.body.data.entries.map((e: { id: string }) => e.id);
    otherWeekEntry = await logHours(chloe, '2027-01-19', 4);
  });

  it('is approved by the manager and audited', async () => {
    const res = await request(app).post(`/api/submissions/${id}/approve`).set('Cookie', managerA);
    expect(res.status).toBe(200);
    expect(res.body.data.submission).toMatchObject({ status: 'APPROVED', decidedBy: { name: 'Maya Manager' } });
    expect((await auditActions(id)).at(-1)).toBe('APPROVE');
  });

  it('returns 409 when approved twice, or submitted again', async () => {
    expect((await request(app).post(`/api/submissions/${id}/approve`).set('Cookie', managerA)).status).toBe(409);
    expect((await submit(W_MAIN)).status).toBe(409);
  });

  it('returns 409 for create, edit and delete in the approved week, and changes nothing', async () => {
    const before = await prisma.timeEntry.findMany({ where: { id: { in: entryIds } }, orderBy: { id: 'asc' } });

    const create = await request(app)
      .post('/api/entries')
      .set('Cookie', chloe)
      .send({ projectId: atlas.id, taskId: task('Meetings'), workDate: '2027-01-07', hours: 1, billable: false });
    expect(create.status).toBe(409);
    expect(create.body.error.message).toMatch(/approved/);
    expect((await request(app).patch(`/api/entries/${entryIds[0]}`).set('Cookie', chloe).send({ hours: 1 })).status).toBe(409);
    expect((await request(app).delete(`/api/entries/${entryIds[0]}`).set('Cookie', chloe)).status).toBe(409);

    const after = await prisma.timeEntry.findMany({ where: { id: { in: entryIds } }, orderBy: { id: 'asc' } });
    expect(after).toEqual(before);
    expect(await prisma.timeEntry.count({ where: { userId: before[0].userId, workDate: new Date('2027-01-07') } })).toBe(0);
    expect((await weekStatus(W_MAIN)).status).toBe('APPROVED');
  });

  it('returns 409 when moving an entry into or out of the approved week', async () => {
    const into = await request(app).patch(`/api/entries/${otherWeekEntry}`).set('Cookie', chloe).send({ workDate: '2027-01-08' });
    expect(into.status).toBe(409);
    const out = await request(app).patch(`/api/entries/${entryIds[0]}`).set('Cookie', chloe).send({ workDate: '2027-01-20' });
    expect(out.status).toBe(409);

    const moved = await request(app).get(`/api/entries/${otherWeekEntry}`).set('Cookie', chloe);
    expect(moved.body.data.entry.workDate).toBe('2027-01-19');
  });

  it('lists it under the APPROVED filter', async () => {
    const res = await request(app).get('/api/submissions?status=APPROVED').set('Cookie', managerA);
    expect(res.body.data.submissions.map((s: { id: string }) => s.id)).toContain(id);
  });
});

describe('rejecting', () => {
  let id: string;

  beforeAll(async () => {
    id = (await weekStatus(W_MAIN)).id;
  });

  it.each([
    ['a missing reason', {}],
    ['a blank reason', { reason: '   ' }],
    ['a too-short reason', { reason: ' a ' }],
    ['a reason over 500 chars', { reason: 'x'.repeat(501) }],
    ['an unknown field', { reason: 'Fix Tuesday', status: 'APPROVED' }],
  ])('returns 400 for %s', async (_label, body) => {
    expect((await request(app).post(`/api/submissions/${id}/reject`).set('Cookie', managerA).send(body)).status).toBe(400);
  });

  it('reopens an approved week with a reason the contributor can see', async () => {
    const res = await request(app)
      .post(`/api/submissions/${id}/reject`)
      .set('Cookie', managerA)
      .send({ reason: '  Tuesday should be on Beacon  ' });
    expect(res.status).toBe(200);
    expect(res.body.data.submission).toMatchObject({ status: 'REJECTED', reason: 'Tuesday should be on Beacon' });

    expect(await weekStatus(W_MAIN)).toMatchObject({
      status: 'REJECTED',
      reason: 'Tuesday should be on Beacon',
      decidedBy: { name: 'Maya Manager' },
    });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: id, action: 'REJECT' } });
    expect(audit.before).toEqual({ status: 'APPROVED' });
    expect(audit.after).toEqual({ status: 'REJECTED', reason: 'Tuesday should be on Beacon' });
  });

  it('returns 409 when rejecting a week that is already rejected', async () => {
    const res = await request(app).post(`/api/submissions/${id}/reject`).set('Cookie', managerA).send({ reason: 'Again' });
    expect(res.status).toBe(409);
  });

  it('lets the contributor edit a rejected week without changing its status or auditing an edit', async () => {
    const editsBefore = (await auditActions(id)).filter((a) => a === 'ENTRY_EDIT_AFTER_SUBMIT').length;
    const entries = await request(app).get(`/api/entries?from=${W_MAIN}&to=2027-01-10`).set('Cookie', chloe);
    const tuesday = entries.body.data.entries.find((e: { workDate: string }) => e.workDate === '2027-01-05');

    expect((await request(app).patch(`/api/entries/${tuesday.id}`).set('Cookie', chloe).send({ hours: 5 })).status).toBe(200);
    expect((await weekStatus(W_MAIN)).status).toBe('REJECTED');
    expect((await auditActions(id)).filter((a) => a === 'ENTRY_EDIT_AFTER_SUBMIT').length).toBe(editsBefore);
  });

  it('clears the reason on resubmit, and a submitted week can be rejected too', async () => {
    const resubmit = await submit(W_MAIN);
    expect(resubmit.status).toBe(200);
    expect(resubmit.body.data.submission).toMatchObject({ status: 'SUBMITTED', reason: null, decidedBy: null });

    const res = await request(app).post(`/api/submissions/${id}/reject`).set('Cookie', managerA).send({ reason: 'Add the standup' });
    expect(res.status).toBe(200);
    expect(res.body.data.submission.status).toBe('REJECTED');
  });

  it('keeps the full history in order in the audit trail', async () => {
    const res = await request(app).get(`/api/submissions/${id}`).set('Cookie', chloe);
    expect(res.body.data.audit.map((a: { action: string }) => a.action)).toEqual([
      'SUBMIT',
      'ENTRY_EDIT_AFTER_SUBMIT',
      'SUBMIT',
      'ENTRY_EDIT_AFTER_SUBMIT',
      'SUBMIT',
      'ENTRY_EDIT_AFTER_SUBMIT',
      'SUBMIT',
      'APPROVE',
      'REJECT',
      'SUBMIT',
      'REJECT',
    ]);
  });
});

describe('concurrency', () => {
  it('never leaves a SUBMITTED week with an edit made after the submit', async () => {
    const entryId = await logHours(chloe, '2027-01-25', 4);

    const [submitRes, editRes] = await Promise.all([
      submit(W_RACE_SUBMIT),
      request(app).patch(`/api/entries/${entryId}`).set('Cookie', chloe).send({ hours: 5 }),
    ]);
    expect(submitRes.status).toBe(200);
    expect(editRes.status).toBe(200);

    // Either the edit landed first (still SUBMITTED, no edit audit) or the submit did (back to DRAFT, one edit audit).
    const week = await weekStatus(W_RACE_SUBMIT);
    const edits = (await auditActions(week.id)).filter((a) => a === 'ENTRY_EDIT_AFTER_SUBMIT').length;
    expect([
      { status: 'SUBMITTED', edits: 0 },
      { status: 'DRAFT', edits: 1 },
    ]).toContainEqual({ status: week.status, edits });
  });

  it('lets exactly one of a concurrent approve and edit win', async () => {
    const entryId = await logHours(chloe, '2027-02-01', 4);
    const id = (await submit(W_RACE_APPROVE)).body.data.submission.id;

    const [approveRes, editRes] = await Promise.all([
      request(app).post(`/api/submissions/${id}/approve`).set('Cookie', managerA),
      request(app).patch(`/api/entries/${entryId}`).set('Cookie', chloe).send({ hours: 6 }),
    ]);

    const outcome = `${approveRes.status}/${editRes.status}/${(await weekStatus(W_RACE_APPROVE)).status}`;
    expect(['200/409/APPROVED', '409/200/DRAFT']).toContain(outcome);
  });
});
