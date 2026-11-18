import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import axios from 'axios';
import * as entriesApi from '@/api/entries.api';
import * as submissionsApi from '@/api/submissions.api';
import type { Entry, EntryInput, EntryWarning } from '@/types/entries';
import type { WeekSubmission } from '@/types/submissions';
import { addDays, weekDays } from '@/utils/dates';
import { apiErrorMessage } from '@/utils/apiError';

const REOPENED_NOTICE = 'You changed a submitted week, so it is back to draft. Submit it again when you are done.';

export const useTimesheetStore = defineStore('timesheet', () => {
  const weekStart = ref<string | null>(null);
  const entries = ref<Entry[]>([]);
  const lockedMonths = ref<string[]>([]); // YYYY-MM months of the visible week that Finance has locked
  const submission = ref<WeekSubmission | null>(null);
  const loading = ref(false);
  const submitting = ref(false);
  const error = ref<string | null>(null);
  const notice = ref<string | null>(null);
  const warnings = ref<EntryWarning[]>([]);
  let inflight: AbortController | null = null;

  const days = computed(() => (weekStart.value ? weekDays(weekStart.value) : []));
  const status = computed(() => submission.value?.status ?? 'DRAFT');
  // UX only: the server returns 409 for any change to an approved week.
  const readOnly = computed(() => status.value === 'APPROVED');
  // UX only: the server (and the database trigger) refuse any write dated in a locked month with 423.
  const isLocked = (date: string) => lockedMonths.value.includes(date.slice(0, 7));
  const lockedDays = computed(() => days.value.filter(isLocked));
  const allLocked = computed(() => days.value.length > 0 && lockedDays.value.length === days.value.length);
  const canSubmit = computed(
    () => !loading.value && !submitting.value && entries.value.length > 0 && (status.value === 'DRAFT' || status.value === 'REJECTED'),
  );

  // Only the visible week is fetched (entries + its status, in parallel). A newer request cancels the older one.
  async function loadWeek(monday: string) {
    inflight?.abort();
    const controller = new AbortController();
    inflight = controller;

    weekStart.value = monday;
    loading.value = true;
    error.value = null;
    notice.value = null;
    warnings.value = [];
    try {
      const [list, week] = await Promise.all([
        entriesApi.fetchEntries(monday, addDays(monday, 6), controller.signal),
        submissionsApi.fetchMyWeek(monday, controller.signal),
      ]);
      entries.value = list.entries;
      lockedMonths.value = list.lockedMonths;
      submission.value = week;
    } catch (err) {
      if (axios.isCancel(err)) return;
      entries.value = [];
      lockedMonths.value = [];
      submission.value = null;
      error.value = apiErrorMessage(err);
    } finally {
      if (inflight === controller) {
        loading.value = false;
        inflight = null;
      }
    }
  }

  // Re-read only the status, e.g. after a 409 tells us the manager approved the week meanwhile.
  async function refreshStatus() {
    const monday = weekStart.value;
    if (!monday) return;
    try {
      const week = await submissionsApi.fetchMyWeek(monday);
      if (weekStart.value === monday) submission.value = week;
    } catch {
      // The next week load will retry; the original error is already shown.
    }
  }

  // After a 423, Finance locked a month while this week was open: re-read which months are locked.
  async function refreshLocks() {
    const monday = weekStart.value;
    if (!monday) return;
    try {
      const list = await entriesApi.fetchEntries(monday, addDays(monday, 6));
      if (weekStart.value === monday) lockedMonths.value = list.lockedMonths;
    } catch {
      // The next week load will retry; the original error is already shown.
    }
  }

  function inVisibleWeek(date: string) {
    return days.value.includes(date);
  }

  // Mirrors the server rule: any change to a SUBMITTED week moves it back to DRAFT.
  function markChanged() {
    if (submission.value?.status !== 'SUBMITTED') return;
    submission.value = { ...submission.value, status: 'DRAFT', submittedAt: null };
    notice.value = REOPENED_NOTICE;
  }

  // Server response is the source of truth; patch local state instead of refetching the week.
  function upsertLocal(entry: Entry) {
    const others = entries.value.filter((e) => e.id !== entry.id);
    entries.value = inVisibleWeek(entry.workDate) ? [...others, entry] : others;
  }

  async function guarded<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 409) void refreshStatus();
      if (axios.isAxiosError(err) && err.response?.status === 423) void refreshLocks();
      throw err;
    }
  }

  async function save(input: EntryInput, existingId?: string) {
    const result = await guarded(() =>
      existingId ? entriesApi.updateEntry(existingId, input) : entriesApi.createEntry(input),
    );
    upsertLocal(result.entry);
    warnings.value = result.warnings;
    markChanged();
    return result;
  }

  async function remove(id: string) {
    await guarded(() => entriesApi.deleteEntry(id));
    entries.value = entries.value.filter((e) => e.id !== id);
    warnings.value = [];
    markChanged();
  }

  async function submitWeek() {
    const monday = weekStart.value;
    if (!monday || !canSubmit.value) return;
    submitting.value = true;
    try {
      const week = await guarded(() => submissionsApi.submitWeek(monday));
      // Ignore a late response if the user already moved to another week.
      if (weekStart.value === monday) {
        submission.value = week;
        notice.value = null;
      }
    } finally {
      submitting.value = false;
    }
  }

  function reset() {
    inflight?.abort();
    weekStart.value = null;
    entries.value = [];
    lockedMonths.value = [];
    submission.value = null;
    warnings.value = [];
    error.value = null;
    notice.value = null;
  }

  return {
    weekStart,
    entries,
    lockedMonths,
    lockedDays,
    allLocked,
    isLocked,
    submission,
    status,
    readOnly,
    canSubmit,
    loading,
    submitting,
    error,
    notice,
    warnings,
    days,
    loadWeek,
    save,
    remove,
    submitWeek,
    reset,
  };
});
