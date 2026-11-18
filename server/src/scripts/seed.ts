/**
 * Demo data: 1 finance, 2 managers, 7 contributors (4 under manager A, 3 under manager B),
 * 4 projects in different timezones with 3 tasks each, and two full weeks of entries (Oct 19–30, 2026).
 * gita@example.com has no seeded entries: a clean login for trying data entry from scratch.
 *
 * Deterministic on purpose (fixed dates, fixed hours) so tests can assert exact totals.
 * Every contributor logs 8 h per weekday: 5 h on their team's first project, 3 h on the second.
 * Team B's second project ("Delta Support Desk", 60 h budget) ends up at 90 h: over budget for Phase 5.
 *
 * Runs only when SEED_DEMO_DATA=true, and skips if any user already exists.
 */
import bcrypt from 'bcrypt';
import { PrismaClient, Role, type Prisma } from '@prisma/client';

export const DEMO_PASSWORD = 'Demo@Pass2026';
const BCRYPT_COST = 12;

const SEED_WEEKS_START = Date.UTC(2026, 9, 19); // Mon Oct 19, 2026
const SEED_WEEKDAYS = 10; // two Mon–Fri weeks

interface TeamSpec {
  manager: { email: string; name: string; timezone: string };
  // seedEntries: false creates a login with an empty timesheet (no seeded hours).
  contributors: { email: string; name: string; timezone: string; seedEntries?: boolean }[];
  projects: { name: string; timezone: string; budgetHours: number; tasks: string[] }[];
}

const FINANCE = { email: 'finance@example.com', name: 'Fiona Finance', timezone: 'Europe/London' };

const TEAMS: TeamSpec[] = [
  {
    manager: { email: 'manager.a@example.com', name: 'Maya Manager', timezone: 'America/New_York' },
    contributors: [
      { email: 'asha@example.com', name: 'Asha Rao', timezone: 'Asia/Kolkata' },
      { email: 'ben@example.com', name: 'Ben Carter', timezone: 'America/New_York' },
      { email: 'chloe@example.com', name: 'Chloe Martin', timezone: 'Europe/London' },
      { email: 'gita@example.com', name: 'Gita Nair', timezone: 'Asia/Kolkata', seedEntries: false },
    ],
    projects: [
      { name: 'Atlas Billing Portal', timezone: 'America/New_York', budgetHours: 400, tasks: ['Development', 'Code Review', 'Meetings'] },
      { name: 'Beacon Mobile App', timezone: 'Europe/London', budgetHours: 300, tasks: ['Development', 'Code Review', 'Meetings'] },
    ],
  },
  {
    manager: { email: 'manager.b@example.com', name: 'Marco Manager', timezone: 'Asia/Kolkata' },
    contributors: [
      { email: 'dev@example.com', name: 'Dev Patel', timezone: 'Asia/Kolkata' },
      { email: 'elena@example.com', name: 'Elena Rossi', timezone: 'Europe/London' },
      { email: 'farid@example.com', name: 'Farid Khan', timezone: 'Australia/Sydney' },
    ],
    projects: [
      { name: 'Comet Data Platform', timezone: 'Asia/Kolkata', budgetHours: 350, tasks: ['Development', 'Code Review', 'Meetings'] },
      { name: 'Delta Support Desk', timezone: 'Australia/Sydney', budgetHours: 60, tasks: ['Support Tickets', 'Knowledge Base', 'Meetings'] },
    ],
  },
];

function seedWeekdays(): Date[] {
  const days: Date[] = [];
  for (let offset = 0; days.length < SEED_WEEKDAYS; offset++) {
    const d = new Date(SEED_WEEKS_START + offset * 86_400_000);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) days.push(d);
  }
  return days;
}

export async function seedDemoData(db: PrismaClient): Promise<{ skipped: boolean }> {
  if ((await db.user.count()) > 0) return { skipped: true };

  // Same password for every demo user, so hash once.
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, BCRYPT_COST);
  const days = seedWeekdays();

  await db.$transaction(async (tx) => {
    await tx.user.create({ data: { ...FINANCE, role: Role.FINANCE, passwordHash } });

    const entries: Prisma.TimeEntryCreateManyInput[] = [];

    for (const team of TEAMS) {
      const manager = await tx.user.create({ data: { ...team.manager, role: Role.MANAGER, passwordHash } });

      const projects: Prisma.ProjectGetPayload<{ include: { tasks: true } }>[] = [];
      for (const p of team.projects) {
        projects.push(
          await tx.project.create({
            data: {
              name: p.name,
              timezone: p.timezone,
              budgetHours: p.budgetHours,
              managerId: manager.id,
              tasks: { create: p.tasks.map((name) => ({ name })) },
            },
            include: { tasks: { orderBy: { name: 'asc' } } },
          }),
        );
      }

      for (const { seedEntries = true, ...c } of team.contributors) {
        const user = await tx.user.create({
          data: { ...c, role: Role.CONTRIBUTOR, managerId: manager.id, passwordHash },
        });
        if (!seedEntries) continue;

        const [primary, secondary] = projects;
        const taskId = (project: (typeof projects)[number], name: string) =>
          project.tasks.find((t) => t.name === name)!.id;
        const primaryTask = taskId(primary, team.projects[0].tasks[0]);
        const secondaryTask = taskId(secondary, team.projects[1].tasks[0]);
        const meetingsTask = taskId(secondary, 'Meetings');

        days.forEach((workDate, i) => {
          entries.push({ userId: user.id, projectId: primary.id, taskId: primaryTask, workDate, hours: 5, billable: true });
          // Every other day the second-project slot is a non-billable meeting.
          const isMeetingDay = i % 2 === 1;
          entries.push({
            userId: user.id,
            projectId: secondary.id,
            taskId: isMeetingDay ? meetingsTask : secondaryTask,
            workDate,
            hours: 3,
            billable: !isMeetingDay,
          });
        });
      }
    }

    await tx.timeEntry.createMany({ data: entries });
  });

  return { skipped: false };
}

async function main() {
  if (process.env.SEED_DEMO_DATA !== 'true') {
    console.log('[seed] SEED_DEMO_DATA is not "true"; skipping demo data.');
    return;
  }
  const db = new PrismaClient();
  try {
    const { skipped } = await seedDemoData(db);
    console.log(skipped ? '[seed] Users already exist; skipping.' : '[seed] Demo data created.');
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[seed] Failed:', err);
    process.exit(1);
  });
}
