import type { Ref, SubmissionStatus } from './submissions';

export interface PeriodLock {
  id: string;
  month: string; // YYYY-MM
  periodStart: string;
  periodEnd: string;
  active: boolean;
  lockedAt: string;
  lockedBy: Ref;
  unlockedAt: string | null;
  unlockedBy: Ref | null;
  unlockReason: string | null;
}

// A week with hours in the month that isn't approved yet (Finance can still lock; this is a warning).
export interface PendingWeek {
  user: Ref;
  weekStart: string;
  status: SubmissionStatus;
  hoursInMonth: number;
}

export interface PendingWeeks {
  pendingWeeks: PendingWeek[];
  pendingTotal: number; // may exceed pendingWeeks.length (the list is capped at 100)
}

export interface LockResult extends PendingWeeks {
  lock: PeriodLock;
}
