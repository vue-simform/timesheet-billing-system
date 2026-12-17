import type { SubmissionStatus } from '@prisma/client';
import { prisma } from '../src/lib/prisma';

// The database itself rejects invalid data, even when the API is bypassed.
describe('database constraints', () => {
  async function anyEntry() {
    return prisma.timeEntry.findFirstOrThrow({ select: { id: true, userId: true, projectId: true, taskId: true } });
  }

  it.each([['0'], ['24.25'], ['1.10'], ['-1']])('rejects hours = %s', async (hours) => {
    const e = await anyEntry();
    await expect(
      prisma.$executeRaw`INSERT INTO "TimeEntry" (id, "userId", "projectId", "taskId", "workDate", hours, billable, "updatedAt")
        VALUES (gen_random_uuid(), ${e.userId}::uuid, ${e.projectId}::uuid, ${e.taskId}::uuid, '2026-10-05', ${hours}::numeric, true, now())`,
    ).rejects.toThrow(/TimeEntry_hours_check/);
  });

  it('rejects a task that belongs to a different project', async () => {
    const e = await anyEntry();
    const otherTask = await prisma.task.findFirstOrThrow({ where: { projectId: { not: e.projectId } }, select: { id: true } });
    await expect(
      prisma.timeEntry.create({
        data: { userId: e.userId, projectId: e.projectId, taskId: otherTask.id, workDate: new Date('2026-10-05'), hours: 1, billable: true },
      }),
    ).rejects.toThrow(/Foreign key constraint/i);
  });

  it('rejects a weekly submission that does not start on a Monday', async () => {
    const e = await anyEntry();
    await expect(
      prisma.weeklySubmission.create({ data: { userId: e.userId, weekStart: new Date('2026-10-20') } }),
    ).rejects.toThrow(/weekStart_monday_check/);
  });

  it.each<[string, { status: SubmissionStatus; submittedAt?: Date; decidedAt?: Date; reason?: string; decided?: boolean }]>([
    ['SUBMITTED without submittedAt', { status: 'SUBMITTED' }],
    ['APPROVED without a decider', { status: 'APPROVED', submittedAt: new Date() }],
    ['REJECTED without a reason', { status: 'REJECTED', submittedAt: new Date(), decidedAt: new Date(), decided: true }],
    ['DRAFT that carries a reason', { status: 'DRAFT', reason: 'stale' }],
  ])('rejects a weekly submission in an impossible state: %s', async (_label, { decided, ...state }) => {
    const e = await anyEntry();
    await expect(
      prisma.weeklySubmission.create({
        data: { userId: e.userId, weekStart: new Date('2026-09-07'), ...state, decidedById: decided ? e.userId : null },
      }),
    ).rejects.toThrow(/WeeklySubmission_status_fields_check/);
  });

  it('rejects a lock that is not exactly one calendar month', async () => {
    const e = await anyEntry();
    await expect(
      prisma.lockedPeriod.create({
        data: { periodStart: new Date('2026-10-01'), periodEnd: new Date('2026-10-15'), lockedById: e.userId },
      }),
    ).rejects.toThrow(/LockedPeriod_month_check/);
  });

  it('rejects a note longer than 500 characters', async () => {
    const e = await anyEntry();
    await expect(
      prisma.$executeRaw`INSERT INTO "TimeEntry" (id, "userId", "projectId", "taskId", "workDate", hours, billable, note, "updatedAt")
        VALUES (gen_random_uuid(), ${e.userId}::uuid, ${e.projectId}::uuid, ${e.taskId}::uuid, '2026-10-05', 1, true, ${'x'.repeat(501)}, now())`,
    ).rejects.toThrow(/TimeEntry_note_length_check/);
  });

  it('rejects a blank task name', async () => {
    const e = await anyEntry();
    await expect(prisma.task.create({ data: { projectId: e.projectId, name: '   ' } })).rejects.toThrow(
      /Task_name_length_check/,
    );
  });

  it('refuses to delete a weekly submission that still has entries', async () => {
    const e = await anyEntry();
    // Own rows in a far-future (never locked) week; the transaction always rolls back, so shared seed data is untouched.
    await expect(
      prisma.$transaction(async (tx) => {
        const sub = await tx.weeklySubmission.create({
          data: { userId: e.userId, weekStart: new Date('2030-01-07') },
          select: { id: true },
        });
        await tx.timeEntry.create({
          data: {
            userId: e.userId, projectId: e.projectId, taskId: e.taskId, workDate: new Date('2030-01-07'),
            hours: 1, billable: true, submissionId: sub.id,
          },
        });
        await tx.weeklySubmission.delete({ where: { id: sub.id } });
        throw new Error('delete was allowed');
      }),
    ).rejects.toThrow(/TimeEntry_submissionId_fkey|Foreign key constraint/i);
  });

  it('keeps the audit log append-only', async () => {
    const e = await anyEntry();
    const row = await prisma.auditLog.create({
      data: { actorId: e.userId, action: 'SUBMIT', entityType: 'Test', entityId: e.id },
    });
    await expect(prisma.auditLog.update({ where: { id: row.id }, data: { entityType: 'Hacked' } })).rejects.toThrow(
      /AUDIT_APPEND_ONLY/,
    );
    await expect(prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/AUDIT_APPEND_ONLY/);
  });

  it('rejects TRUNCATE on the audit log', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`TRUNCATE TABLE "AuditLog"`;
        throw new Error('truncate was allowed'); // rolls back, so a missing guard can't empty the shared database
      }),
    ).rejects.toThrow(/TRUNCATE_FORBIDDEN/);
  });
});
