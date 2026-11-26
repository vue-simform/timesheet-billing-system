import { http } from './http';
import type { LockResult, PendingWeeks, PeriodLock } from '@/types/locks';

// Finance only (the server returns 403 for other roles).

export async function fetchLocks(year: number, signal?: AbortSignal): Promise<PeriodLock[]> {
  const res = await http.get<{ data: { locks: PeriodLock[] } }>('/locks', { params: { year }, signal });
  return res.data.data.locks;
}

export async function fetchPending(month: string, signal?: AbortSignal): Promise<PendingWeeks> {
  const res = await http.get<{ data: PendingWeeks }>('/locks/pending', { params: { month }, signal });
  return res.data.data;
}

export async function lockMonth(month: string): Promise<LockResult> {
  const res = await http.post<{ data: LockResult }>('/locks', { month });
  return res.data.data;
}

export async function unlockPeriod(id: string, reason: string): Promise<PeriodLock> {
  const res = await http.post<{ data: { lock: PeriodLock } }>(`/locks/${encodeURIComponent(id)}/unlock`, { reason });
  return res.data.data.lock;
}
