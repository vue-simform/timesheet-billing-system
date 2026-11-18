import { defineStore } from 'pinia';
import { ref } from 'vue';
import axios from 'axios';
import * as submissionsApi from '@/api/submissions.api';
import type { ReviewStatus, SubmissionDetail, TeamSubmission } from '@/types/submissions';
import { apiErrorMessage } from '@/utils/apiError';

// Manager's review queue. The server scopes everything to the manager's direct reports.
export const useApprovalsStore = defineStore('approvals', () => {
  const status = ref<ReviewStatus>('SUBMITTED');
  const list = ref<TeamSubmission[]>([]);
  const listLoading = ref(false);
  const listError = ref<string | null>(null);

  const detail = ref<SubmissionDetail | null>(null);
  const detailLoading = ref(false);
  const detailError = ref<string | null>(null);

  let listRequest: AbortController | null = null;
  let detailRequest: AbortController | null = null;

  async function loadList(next: ReviewStatus = status.value) {
    listRequest?.abort();
    const controller = new AbortController();
    listRequest = controller;

    status.value = next;
    listLoading.value = true;
    listError.value = null;
    try {
      list.value = await submissionsApi.fetchTeamSubmissions(next, controller.signal);
    } catch (err) {
      if (axios.isCancel(err)) return;
      list.value = [];
      listError.value = apiErrorMessage(err);
    } finally {
      if (listRequest === controller) {
        listLoading.value = false;
        listRequest = null;
      }
    }
  }

  async function open(id: string) {
    detailRequest?.abort();
    const controller = new AbortController();
    detailRequest = controller;

    detailLoading.value = true;
    detailError.value = null;
    try {
      detail.value = await submissionsApi.fetchSubmission(id, controller.signal);
    } catch (err) {
      if (axios.isCancel(err)) return;
      detail.value = null;
      detailError.value = apiErrorMessage(err);
    } finally {
      if (detailRequest === controller) {
        detailLoading.value = false;
        detailRequest = null;
      }
    }
  }

  function close() {
    detailRequest?.abort();
    detail.value = null;
    detailError.value = null;
  }

  // After a decision, refresh both views: the week moved to another status tab.
  async function approve(id: string) {
    await submissionsApi.approveSubmission(id);
    await Promise.all([open(id), loadList()]);
  }

  async function reject(id: string, reason: string) {
    await submissionsApi.rejectSubmission(id, reason);
    await Promise.all([open(id), loadList()]);
  }

  function reset() {
    listRequest?.abort();
    detailRequest?.abort();
    status.value = 'SUBMITTED';
    list.value = [];
    listError.value = null;
    detail.value = null;
    detailError.value = null;
  }

  return { status, list, listLoading, listError, detail, detailLoading, detailError, loadList, open, close, approve, reject, reset };
});
