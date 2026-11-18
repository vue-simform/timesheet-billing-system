import { Prisma, type AuditAction } from '@prisma/client';

type Tx = Prisma.TransactionClient;

export const AuditEntity = {
  WeeklySubmission: 'WeeklySubmission',
  LockedPeriod: 'LockedPeriod',
} as const;

export interface AuditEvent {
  actorId: string;
  action: AuditAction;
  entityType: (typeof AuditEntity)[keyof typeof AuditEntity];
  entityId: string;
  before?: Prisma.InputJsonObject | null;
  after?: Prisma.InputJsonObject | null;
}

/**
 * Append-only audit trail. Always called with the SAME transaction as the change it records,
 * so a change and its audit row commit (or roll back) together. A DB trigger blocks UPDATE/DELETE.
 */
export async function log(tx: Tx, event: AuditEvent): Promise<void> {
  await logMany(tx, [event]);
}

export async function logMany(tx: Tx, events: AuditEvent[]): Promise<void> {
  if (events.length === 0) return;
  await tx.auditLog.createMany({
    data: events.map((e) => ({
      actorId: e.actorId,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      before: e.before ?? Prisma.DbNull,
      after: e.after ?? Prisma.DbNull,
    })),
  });
}
