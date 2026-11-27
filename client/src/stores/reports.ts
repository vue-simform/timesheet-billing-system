import { defineStore } from 'pinia';
import { ref } from 'vue';
import axios from 'axios';
import * as reportsApi from '@/api/reports.api';
import type { BudgetReport, Rollup, RollupQuery } from '@/types/reports';
import { apiErrorMessage } from '@/utils/apiError';

// Reports page: one rollup and one budget report at a time. Every total is computed by the server.
export const useReportsStore = defineStore('reports', () => {
  const rollup = ref<Rollup | null>(null);
  const rollupLoading = ref(false);
  const rollupError = ref<string | null>(null);

  const budget = ref<BudgetReport | null>(null);
  const budgetLoading = ref(false);
  const budgetError = ref<string | null>(null);

  let rollupRequest: AbortController | null = null;
  let budgetRequest: AbortController | null = null;

  // Stale requests are cancelled, so a slow older response can never overwrite a newer one.
  async function loadRollup(query: RollupQuery) {
    rollupRequest?.abort();
    const controller = new AbortController();
    rollupRequest = controller;
    rollupLoading.value = true;
    rollupError.value = null;
    try {
      rollup.value = await reportsApi.fetchRollup(query, controller.signal);
    } catch (err) {
      if (axios.isCancel(err)) return;
      rollup.value = null;
      rollupError.value = apiErrorMessage(err);
    } finally {
      if (rollupRequest === controller) {
        rollupLoading.value = false;
        rollupRequest = null;
      }
    }
  }

  async function loadBudget(asOf: string | null) {
    budgetRequest?.abort();
    const controller = new AbortController();
    budgetRequest = controller;
    budgetLoading.value = true;
    budgetError.value = null;
    try {
      budget.value = await reportsApi.fetchBudget(asOf, controller.signal);
    } catch (err) {
      if (axios.isCancel(err)) return;
      budget.value = null;
      budgetError.value = apiErrorMessage(err);
    } finally {
      if (budgetRequest === controller) {
        budgetLoading.value = false;
        budgetRequest = null;
      }
    }
  }

  function reset() {
    rollupRequest?.abort();
    budgetRequest?.abort();
    rollup.value = null;
    budget.value = null;
    rollupError.value = null;
    budgetError.value = null;
  }

  return { rollup, rollupLoading, rollupError, budget, budgetLoading, budgetError, loadRollup, loadBudget, reset };
});
