export type SubmissionStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
export type ReviewStatus = Exclude<SubmissionStatus, 'DRAFT'>;
export type AuditAction = 'SUBMIT' | 'APPROVE' | 'REJECT' | 'LOCK' | 'UNLOCK' | 'RELOCK' | 'ENTRY_EDIT_AFTER_SUBMIT';

export interface Ref {
  id: string;
  name: string;
}

// GET /submissions/week: a never-submitted week comes back as a virtual DRAFT with id null.
export interface WeekSubmission {
  id: string | null;
  weekStart: string;
  status: SubmissionStatus;
  submittedAt: string | null;
  decidedAt: string | null;
  reason: string | null;
  decidedBy: Ref | null;
}

export interface TeamSubmission {
  id: string;
  weekStart: string;
  status: ReviewStatus;
  submittedAt: string | null;
  decidedAt: string | null;
  user: Ref;
  totalHours: number;
  billableHours: number;
}

export interface SubmissionEntry {
  id: string;
  workDate: string;
  hours: number;
  billable: boolean;
  note: string | null;
  project: Ref;
  task: Ref;
}

export interface AuditEvent {
  id: string;
  action: AuditAction;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
  actor: Ref;
}

export interface SubmissionDetail {
  submission: WeekSubmission & { id: string; user: Ref };
  entries: SubmissionEntry[];
  audit: AuditEvent[];
  lockedMonths: string[]; // YYYY-MM months of this week that Finance has locked
}

export const STATUS_LABELS: Record<SubmissionStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export const AUDIT_LABELS: Record<AuditAction, string> = {
  SUBMIT: 'Submitted',
  APPROVE: 'Approved',
  REJECT: 'Rejected',
  LOCK: 'Period locked',
  UNLOCK: 'Period unlocked',
  RELOCK: 'Period locked again',
  ENTRY_EDIT_AFTER_SUBMIT: 'Edited after submit (back to draft)',
};
