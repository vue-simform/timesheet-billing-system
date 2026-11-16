import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import axios from 'axios';
import * as entriesApi from '@/api/entries.api';
import type { Entry, EntryInput, EntryWarning } from '@/types/entries';
import { addDays, weekDays } from '@/utils/dates';
import { apiErrorMessage } from '@/utils/apiError';

export const useTimesheetStore = defineStore('timesheet', () => {
  const weekStart = ref<string | null>(null);
  const entries = ref<Entry[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const warnings = ref<EntryWarning[]>([]);
  let inflight: AbortController | null = null;

  const days = computed(() => (weekStart.value ? weekDays(weekStart.value) : []));

  // Only the visible week is fetched. A newer request cancels the older one (fast week navigation).
  async function loadWeek(monday: string) {
    inflight?.abort();
    const controller = new AbortController();
    inflight = controller;

    weekStart.value = monday;
    loading.value = true;
    error.value = null;
    warnings.value = [];
    try {
      entries.value = await entriesApi.fetchEntries(monday, addDays(monday, 6), controller.signal);
    } catch (err) {
      if (axios.isCancel(err)) return;
      entries.value = [];
      error.value = apiErrorMessage(err);
    } finally {
      if (inflight === controller) {
        loading.value = false;
        inflight = null;
      }
    }
  }

  function inVisibleWeek(date: string) {
    return days.value.includes(date);
  }

  // Server response is the source of truth; patch local state instead of refetching the week.
  function upsertLocal(entry: Entry) {
    const others = entries.value.filter((e) => e.id !== entry.id);
    entries.value = inVisibleWeek(entry.workDate) ? [...others, entry] : others;
  }

  async function save(input: EntryInput, existingId?: string) {
    const result = existingId ? await entriesApi.updateEntry(existingId, input) : await entriesApi.createEntry(input);
    upsertLocal(result.entry);
    warnings.value = result.warnings;
    return result;
  }

  async function remove(id: string) {
    await entriesApi.deleteEntry(id);
    entries.value = entries.value.filter((e) => e.id !== id);
    warnings.value = [];
  }

  function reset() {
    inflight?.abort();
    weekStart.value = null;
    entries.value = [];
    warnings.value = [];
    error.value = null;
  }

  return { weekStart, entries, loading, error, warnings, days, loadWeek, save, remove, reset };
});
