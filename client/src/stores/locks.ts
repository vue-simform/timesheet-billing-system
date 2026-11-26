import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import axios from 'axios';
import * as locksApi from '@/api/locks.api';
import type { PeriodLock } from '@/types/locks';
import { apiErrorMessage } from '@/utils/apiError';

export interface MonthRow {
  month: string; // YYYY-MM
  active: PeriodLock | null; // the current lock, if the month is locked
  history: PeriodLock[]; // earlier locks that were unlocked, oldest first
}

// Finance "Period locks" screen: one year at a time (the server bounds the list per year).
export const useLocksStore = defineStore('locks', () => {
  const year = ref<number | null>(null);
  const locks = ref<PeriodLock[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  let inflight: AbortController | null = null;

  const months = computed<MonthRow[]>(() => {
    if (year.value === null) return [];
    return Array.from({ length: 12 }, (_, i) => {
      const month = `${year.value}-${String(i + 1).padStart(2, '0')}`;
      const rows = locks.value.filter((l) => l.month === month);
      return { month, active: rows.find((l) => l.active) ?? null, history: rows.filter((l) => !l.active) };
    });
  });

  async function loadYear(y: number) {
    inflight?.abort();
    const controller = new AbortController();
    inflight = controller;
    year.value = y;
    loading.value = true;
    error.value = null;
    try {
      locks.value = await locksApi.fetchLocks(y, controller.signal);
    } catch (err) {
      if (axios.isCancel(err)) return;
      locks.value = [];
      error.value = apiErrorMessage(err);
    } finally {
      if (inflight === controller) {
        loading.value = false;
        inflight = null;
      }
    }
  }

  // Server response is the source of truth; patch local state instead of refetching the year.
  function upsert(lock: PeriodLock) {
    locks.value = [...locks.value.filter((l) => l.id !== lock.id), lock].sort(
      (a, b) => a.month.localeCompare(b.month) || a.lockedAt.localeCompare(b.lockedAt),
    );
  }

  async function lock(month: string) {
    const result = await locksApi.lockMonth(month);
    if (month.startsWith(`${year.value}-`)) upsert(result.lock);
    return result;
  }

  // Preview before locking: weeks with hours in the month that aren't approved yet.
  function fetchPending(month: string, signal?: AbortSignal) {
    return locksApi.fetchPending(month, signal);
  }

  async function unlock(id: string, reason: string) {
    upsert(await locksApi.unlockPeriod(id, reason));
  }

  function reset() {
    inflight?.abort();
    year.value = null;
    locks.value = [];
    error.value = null;
  }

  return { year, locks, months, loading, error, loadYear, lock, unlock, fetchPending, reset };
});
