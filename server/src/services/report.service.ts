import { Prisma, Role } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { HttpError } from '../utils/HttpError';
import type { AuthUser } from '../utils/jwt';
import { monthBounds } from '../utils/time';
import type { BudgetQuery, RollupDimension, RollupQuery } from '../validators/report.validators';

/**
 * Rollups and the budget report (README "Design decisions": computed on read).
 * Every number is one SQL aggregate over TimeEntry; nothing is summed in Node. Because nothing is stored,
 * there is no derived total to keep in sync, and a locked month's totals cannot drift: its rows can't change.
 *
 * Scope: a manager sees only the projects they manage (all contributors' hours on them); finance sees all.
 * Contributors are rejected at the route (403) and again here.
 */

export const ROLLUP_ROW_LIMIT = 1000;
export const BUDGET_ROW_LIMIT = 500;

// Fixed whitelist: user input only picks keys of this map, never SQL text.
const DIMENSION_SQL: Record<RollupDimension, { select: Prisma.Sql; group: Prisma.Sql; order: Prisma.Sql }> = {
  person: {
    select: Prisma.sql`u.id AS "userId", u.name AS "userName"`,
    group: Prisma.sql`u.id, u.name`,
    order: Prisma.sql`u.name, u.id`,
  },
  project: {
    select: Prisma.sql`p.id AS "projectId", p.name AS "projectName"`,
    group: Prisma.sql`p.id, p.name`,
    order: Prisma.sql`p.name`,
  },
  month: {
    select: Prisma.sql`to_char(date_trunc('month', e."workDate"), 'YYYY-MM') AS month`,
    group: Prisma.sql`date_trunc('month', e."workDate")`,
    order: Prisma.sql`date_trunc('month', e."workDate")`,
  },
};

/**
 * The caller's scope as SQL fragments: `entries` is appended to a WHERE on TimeEntry e (the IN (...) form lets
 * Postgres use the (projectId, workDate) index), `projects` is a WHERE on Project p.
 */
function reportScope(user: AuthUser): { entries: Prisma.Sql; projects: Prisma.Sql } {
  switch (user.role) {
    case Role.MANAGER:
      return {
        entries: Prisma.sql`AND e."projectId" IN (SELECT id FROM "Project" WHERE "managerId" = ${user.id}::uuid)`,
        projects: Prisma.sql`WHERE p."managerId" = ${user.id}::uuid`,
      };
    case Role.FINANCE:
      return { entries: Prisma.empty, projects: Prisma.empty };
    default:
      throw HttpError.forbidden('Only managers and finance can view reports');
  }
}

interface RollupRow {
  userId?: string;
  userName?: string;
  projectId?: string;
  projectName?: string;
  month?: string;
  total: Prisma.Decimal;
  billable: Prisma.Decimal;
}

interface TotalsRow {
  total: Prisma.Decimal;
  billable: Prisma.Decimal;
}

const hoursOf = (total: Prisma.Decimal, billable: Prisma.Decimal) => {
  const t = Number(total);
  const b = Number(billable);
  return { totalHours: t, billableHours: b, nonBillableHours: Number((t - b).toFixed(2)) };
};

export async function rollup(user: AuthUser, query: RollupQuery) {
  const scope = reportScope(user);
  const from = monthBounds(query.from).start;
  const to = monthBounds(query.to).end;
  const dims = query.groupBy.map((d) => DIMENSION_SQL[d]);

  const range = Prisma.sql`e."workDate" BETWEEN ${from}::date AND ${to}::date ${scope.entries}`;

  const [rows, [totals]] = await Promise.all([
    prisma.$queryRaw<RollupRow[]>`
      SELECT ${Prisma.join(dims.map((d) => d.select))},
             SUM(e.hours)::numeric AS total,
             COALESCE(SUM(e.hours) FILTER (WHERE e.billable), 0)::numeric AS billable
      FROM "TimeEntry" e
      JOIN "User" u ON u.id = e."userId"
      JOIN "Project" p ON p.id = e."projectId"
      WHERE ${range}
      GROUP BY ${Prisma.join(dims.map((d) => d.group))}
      ORDER BY ${Prisma.join(dims.map((d) => d.order))}
      LIMIT ${ROLLUP_ROW_LIMIT + 1}`,
    prisma.$queryRaw<TotalsRow[]>`
      SELECT COALESCE(SUM(e.hours), 0)::numeric AS total,
             COALESCE(SUM(e.hours) FILTER (WHERE e.billable), 0)::numeric AS billable
      FROM "TimeEntry" e
      WHERE ${range}`,
  ]);

  const truncated = rows.length > ROLLUP_ROW_LIMIT;
  return {
    groupBy: query.groupBy,
    from: query.from,
    to: query.to,
    rows: rows.slice(0, ROLLUP_ROW_LIMIT).map(({ total, billable, ...keys }) => ({ ...keys, ...hoursOf(total, billable) })),
    totals: hoursOf(totals.total, totals.billable),
    truncated,
  };
}

interface BudgetRow {
  projectId: string;
  projectName: string;
  timezone: string;
  managerName: string;
  budgetHours: Prisma.Decimal;
  total: Prisma.Decimal;
  billable: Prisma.Decimal;
}

/**
 * Hours logged against each project's budget (lifetime allocation), optionally only up to the end of `asOf`.
 * One GROUP BY over TimeEntry; projects with no hours still appear (LEFT JOIN, 0 h).
 */
export async function budget(user: AuthUser, query: BudgetQuery) {
  const scope = reportScope(user);
  const upTo = query.asOf ? Prisma.sql`AND e."workDate" <= ${monthBounds(query.asOf).end}::date` : Prisma.empty;

  // Aggregate TimeEntry per project first, then join the (few) project rows: ~5x faster than joining every
  // entry to Project/User before grouping (387 ms -> 77 ms at 274k entries; README "Performance").
  const rows = await prisma.$queryRaw<BudgetRow[]>`
    SELECT p.id AS "projectId", p.name AS "projectName", p.timezone, m.name AS "managerName", p."budgetHours",
           COALESCE(t.total, 0)::numeric AS total,
           COALESCE(t.billable, 0)::numeric AS billable
    FROM "Project" p
    JOIN "User" m ON m.id = p."managerId"
    LEFT JOIN (
      SELECT e."projectId", SUM(e.hours) AS total, SUM(e.hours) FILTER (WHERE e.billable) AS billable
      FROM "TimeEntry" e
      WHERE TRUE ${upTo} ${scope.entries}
      GROUP BY e."projectId"
    ) t ON t."projectId" = p.id
    ${scope.projects}
    ORDER BY p.name
    LIMIT ${BUDGET_ROW_LIMIT + 1}`;

  const projects = rows.slice(0, BUDGET_ROW_LIMIT).map((r) => {
    const budgetHours = Number(r.budgetHours);
    const hours = hoursOf(r.total, r.billable);
    return {
      projectId: r.projectId,
      projectName: r.projectName,
      timezone: r.timezone,
      managerName: r.managerName,
      budgetHours,
      loggedHours: hours.totalHours,
      billableHours: hours.billableHours,
      nonBillableHours: hours.nonBillableHours,
      remainingHours: Number((budgetHours - hours.totalHours).toFixed(2)),
      // null when there is no budget to measure against (0 h budget).
      percentUsed: budgetHours > 0 ? Math.round((hours.totalHours / budgetHours) * 1000) / 10 : null,
      overBudget: hours.totalHours > budgetHours,
    };
  });

  return { asOf: query.asOf ?? null, projects, truncated: rows.length > BUDGET_ROW_LIMIT };
}
