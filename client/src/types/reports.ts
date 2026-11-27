export type RollupDimension = 'person' | 'project' | 'month';

export interface Hours {
  totalHours: number;
  billableHours: number;
  nonBillableHours: number;
}

export interface RollupRow extends Hours {
  userId?: string;
  userName?: string;
  projectId?: string;
  projectName?: string;
  month?: string; // YYYY-MM
}

export interface Rollup {
  groupBy: RollupDimension[];
  from: string;
  to: string;
  rows: RollupRow[];
  totals: Hours;
  truncated: boolean;
}

export interface RollupQuery {
  groupBy: RollupDimension[];
  from: string; // YYYY-MM
  to: string; // YYYY-MM
}

export interface BudgetRow {
  projectId: string;
  projectName: string;
  timezone: string;
  managerName: string;
  budgetHours: number;
  loggedHours: number;
  billableHours: number;
  nonBillableHours: number;
  remainingHours: number;
  percentUsed: number | null;
  overBudget: boolean;
}

export interface BudgetReport {
  asOf: string | null;
  projects: BudgetRow[];
  truncated: boolean;
}
