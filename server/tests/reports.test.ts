import request from 'supertest';
import { createApp } from '../src/app';
import { loginAs, USERS } from './helpers';

const app = createApp();

/**
 * Rollups and budget report: exact match against the deterministic seed (README "Seeded projects").
 * Only October 2026 is asserted exactly: other test files write entries from November 2026 onwards, never before.
 *
 * Seed: 6 contributors x 10 weekdays (Oct 19-30) x 8 h. Per day: 5 h billable on the team's first project,
 * 3 h on the second (billable every other day, otherwise a non-billable meeting).
 */
const OCT = { from: '2026-10', to: '2026-10' };

let finance: string;
let managerA: string;
let managerB: string;
let contributor: string;

beforeAll(async () => {
  [finance, managerA, managerB, contributor] = await Promise.all([
    loginAs(app, USERS.finance),
    loginAs(app, USERS.managerA),
    loginAs(app, USERS.managerB),
    loginAs(app, USERS.contributorA),
  ]);
});

const rollup = (cookie: string, query: Record<string, string>) =>
  request(app).get('/api/reports/rollup').query(query).set('Cookie', cookie);

const budget = (cookie: string, query: Record<string, string> = {}) =>
  request(app).get('/api/reports/budget').query(query).set('Cookie', cookie);

const hours = (totalHours: number, billableHours: number) => ({
  totalHours,
  billableHours,
  nonBillableHours: totalHours - billableHours,
});

describe('access to the report routes', () => {
  it('returns 403 when a contributor asks for a rollup or the budget report', async () => {
    expect((await rollup(contributor, { groupBy: 'project', ...OCT })).status).toBe(403);
    expect((await budget(contributor)).status).toBe(403);
  });

  it.each<[string, Record<string, string>]>([
    ['an unknown dimension', { groupBy: 'team', ...OCT }],
    ['SQL in groupBy', { groupBy: 'project; DROP TABLE "TimeEntry"', ...OCT }],
    ['a repeated dimension', { groupBy: 'project,project', ...OCT }],
    ['a missing groupBy', { ...OCT }],
    ['a month that does not exist', { groupBy: 'project', from: '2026-13', to: '2026-13' }],
    ['"to" before "from"', { groupBy: 'project', from: '2026-10', to: '2026-09' }],
    ['a range over 36 months', { groupBy: 'month', from: '2024-01', to: '2027-01' }],
    ['an unknown parameter', { groupBy: 'project', ...OCT, userId: 'x' }],
  ])('returns 400 for %s', async (_label, query) => {
    const res = await rollup(finance, query);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 for a malformed asOf month on the budget report', async () => {
    expect((await budget(finance, { asOf: '2026-1' })).status).toBe(400);
  });
});

describe('GET /api/reports/rollup', () => {
  it('totals October by project across all projects for finance', async () => {
    const res = await rollup(finance, { groupBy: 'project', ...OCT });
    expect(res.status).toBe(200);
    expect(res.body.data.rows.map(({ projectId: _id, ...r }: { projectId: string }) => r)).toEqual([
      { projectName: 'Atlas Billing Portal', ...hours(150, 150) },
      { projectName: 'Beacon Mobile App', ...hours(90, 45) },
      { projectName: 'Comet Data Platform', ...hours(150, 150) },
      { projectName: 'Delta Support Desk', ...hours(90, 45) },
    ]);
    expect(res.body.data.totals).toEqual(hours(480, 390));
    expect(res.body.data.truncated).toBe(false);
  });

  it("shows a manager only their own projects, never the other team's", async () => {
    const res = await rollup(managerA, { groupBy: 'project', ...OCT });
    expect(res.status).toBe(200);
    expect(res.body.data.rows.map((r: { projectName: string }) => r.projectName)).toEqual([
      'Atlas Billing Portal',
      'Beacon Mobile App',
    ]);
    expect(res.body.data.totals).toEqual(hours(240, 195));
  });

  it("totals by person within the manager's projects", async () => {
    const res = await rollup(managerB, { groupBy: 'person', ...OCT });
    expect(res.status).toBe(200);
    expect(res.body.data.rows.map(({ userId: _id, ...r }: { userId: string }) => r)).toEqual([
      { userName: 'Dev Patel', ...hours(80, 65) },
      { userName: 'Elena Rossi', ...hours(80, 65) },
      { userName: 'Farid Khan', ...hours(80, 65) },
    ]);
  });

  it('totals by month', async () => {
    const res = await rollup(finance, { groupBy: 'month', from: '2026-09', to: '2026-10' });
    expect(res.status).toBe(200);
    // Months with no hours have no row (September).
    expect(res.body.data.rows).toEqual([{ month: '2026-10', ...hours(480, 390) }]);
  });

  it('combines dimensions in the order given (project/month rollup)', async () => {
    const res = await rollup(managerB, { groupBy: 'project,month', ...OCT });
    expect(res.status).toBe(200);
    expect(res.body.data.groupBy).toEqual(['project', 'month']);
    expect(res.body.data.rows.map(({ projectId: _id, ...r }: { projectId: string }) => r)).toEqual([
      { projectName: 'Comet Data Platform', month: '2026-10', ...hours(150, 150) },
      { projectName: 'Delta Support Desk', month: '2026-10', ...hours(90, 45) },
    ]);
  });

  it('returns no rows and zero totals for a range with no hours', async () => {
    const res = await rollup(finance, { groupBy: 'person,project,month', from: '2020-01', to: '2020-12' });
    expect(res.status).toBe(200);
    expect(res.body.data.rows).toEqual([]);
    expect(res.body.data.totals).toEqual(hours(0, 0));
  });
});

describe('GET /api/reports/budget', () => {
  const ATLAS = {
    projectName: 'Atlas Billing Portal',
    budgetHours: 400,
    loggedHours: 150,
    billableHours: 150,
    nonBillableHours: 0,
    remainingHours: 250,
    percentUsed: 37.5,
    overBudget: false,
  };
  const BEACON = {
    projectName: 'Beacon Mobile App',
    budgetHours: 300,
    loggedHours: 90,
    billableHours: 45,
    nonBillableHours: 45,
    remainingHours: 210,
    percentUsed: 30,
    overBudget: false,
  };
  const COMET = {
    projectName: 'Comet Data Platform',
    budgetHours: 350,
    loggedHours: 150,
    billableHours: 150,
    nonBillableHours: 0,
    remainingHours: 200,
    percentUsed: 42.9,
    overBudget: false,
  };
  const DELTA = {
    projectName: 'Delta Support Desk',
    budgetHours: 60,
    loggedHours: 90,
    billableHours: 45,
    nonBillableHours: 45,
    remainingHours: -30,
    percentUsed: 150,
    overBudget: true,
  };

  it('reports every project against its budget as of October for finance, with Delta over budget', async () => {
    const res = await budget(finance, { asOf: '2026-10' });
    expect(res.status).toBe(200);
    expect(res.body.data.asOf).toBe('2026-10');
    expect(res.body.data.projects).toEqual([
      expect.objectContaining(ATLAS),
      expect.objectContaining(BEACON),
      expect.objectContaining(COMET),
      expect.objectContaining(DELTA),
    ]);
  });

  it("shows a manager only their own projects' budgets", async () => {
    const res = await budget(managerA, { asOf: '2026-10' });
    expect(res.status).toBe(200);
    expect(res.body.data.projects).toEqual([expect.objectContaining(ATLAS), expect.objectContaining(BEACON)]);
  });

  it('counts every hour ever logged when asOf is omitted', async () => {
    const res = await budget(managerB);
    expect(res.status).toBe(200);
    const delta = res.body.data.projects.find((p: { projectName: string }) => p.projectName === 'Delta Support Desk');
    // At least the seeded hours (other test files may add later entries).
    expect(delta.loggedHours).toBeGreaterThanOrEqual(90);
    expect(delta.overBudget).toBe(true);
    expect(res.body.data.asOf).toBeNull();
  });

  it('shows zero hours for a month before any entries', async () => {
    const res = await budget(finance, { asOf: '2026-09' });
    expect(res.status).toBe(200);
    for (const p of res.body.data.projects) {
      expect(p.loggedHours).toBe(0);
      expect(p.overBudget).toBe(false);
      expect(p.remainingHours).toBe(p.budgetHours);
    }
  });
});
