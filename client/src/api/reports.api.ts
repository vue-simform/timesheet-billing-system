import { http } from './http';
import type { BudgetReport, Rollup, RollupQuery } from '@/types/reports';

// Managers (own projects) and finance (all projects); the server returns 403 for contributors.

export async function fetchRollup(query: RollupQuery, signal?: AbortSignal): Promise<Rollup> {
  const res = await http.get<{ data: Rollup }>('/reports/rollup', {
    params: { groupBy: query.groupBy.join(','), from: query.from, to: query.to },
    signal,
  });
  return res.data.data;
}

export async function fetchBudget(asOf: string | null, signal?: AbortSignal): Promise<BudgetReport> {
  const res = await http.get<{ data: BudgetReport }>('/reports/budget', {
    params: asOf ? { asOf } : {},
    signal,
  });
  return res.data.data;
}
