<script setup lang="ts">
import { computed, onMounted } from 'vue';
import SubmissionReview from '@/components/SubmissionReview.vue';
import { useApprovalsStore } from '@/stores/approvals';
import { useAuthStore } from '@/stores/auth';
import type { ReviewStatus, TeamSubmission } from '@/types/submissions';
import { formatDateTime, formatHours as fmt, formatWeek } from '@/utils/dates';

const TABS: { status: ReviewStatus; label: string }[] = [
  { status: 'SUBMITTED', label: 'Pending' },
  { status: 'APPROVED', label: 'Approved' },
  { status: 'REJECTED', label: 'Rejected' },
];

const approvals = useApprovalsStore();
const auth = useAuthStore();
const tz = computed(() => auth.user?.timezone ?? 'UTC');
const isPending = computed(() => approvals.status === 'SUBMITTED');

function when(s: TeamSubmission) {
  const at = isPending.value ? s.submittedAt : s.decidedAt;
  return at ? formatDateTime(at, tz.value) : '–';
}

function selectTab(status: ReviewStatus) {
  if (status === approvals.status) return;
  approvals.close();
  void approvals.loadList(status);
}

onMounted(() => {
  void approvals.loadList();
});
</script>

<template>
  <section class="card">
    <header class="list-header">
      <div>
        <h1>Approvals</h1>
        <p class="muted">Weekly timesheets from your direct reports.</p>
      </div>
      <div class="tabs" role="group" aria-label="Filter by status">
        <button
          v-for="t in TABS"
          :key="t.status"
          type="button"
          :class="{ active: approvals.status === t.status }"
          :aria-pressed="approvals.status === t.status"
          @click="selectTab(t.status)"
        >
          {{ t.label }}
        </button>
      </div>
    </header>

    <p v-if="approvals.listError" class="form-error" role="alert">{{ approvals.listError }}</p>

    <div class="table-wrap" :aria-busy="approvals.listLoading">
      <table class="list">
        <thead>
          <tr>
            <th scope="col">Contributor</th>
            <th scope="col">Week</th>
            <th scope="col" class="num">Hours</th>
            <th scope="col" class="num">Billable</th>
            <th scope="col">{{ isPending ? 'Submitted' : 'Decided' }}</th>
            <th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in approvals.list" :key="s.id" :class="{ selected: approvals.detail?.submission.id === s.id }">
            <td>{{ s.user.name }}</td>
            <td>{{ formatWeek(s.weekStart) }}</td>
            <td class="num">{{ fmt(s.totalHours) }}</td>
            <td class="num">{{ fmt(s.billableHours) }}</td>
            <td class="muted">{{ when(s) }}</td>
            <td class="num">
              <button type="button" :disabled="approvals.detailLoading" @click="approvals.open(s.id)">Review</button>
            </td>
          </tr>
          <tr v-if="approvals.list.length === 0 && !approvals.listLoading">
            <td colspan="6" class="empty">
              {{ isPending ? 'Nothing waiting for approval.' : 'No weeks in this list yet.' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <p v-if="approvals.detailError" class="form-error detail-error" role="alert">{{ approvals.detailError }}</p>
  <SubmissionReview v-if="approvals.detail" :detail="approvals.detail" @close="approvals.close()" />
</template>

<style scoped>
.list-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
h1 {
  margin: 0;
  font-size: 1.4rem;
}
.list-header .muted {
  margin: 4px 0 0;
}
.tabs {
  display: flex;
  gap: 6px;
}
.tabs button.active {
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.table-wrap {
  overflow-x: auto;
}
.table-wrap[aria-busy='true'] {
  opacity: 0.6;
}
.list {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}
.list th,
.list td {
  border-bottom: 1px solid var(--border);
  padding: 8px;
  text-align: left;
  white-space: nowrap;
}
.list thead th {
  color: var(--muted);
  font-weight: 600;
}
.list .num {
  text-align: right;
}
.list tr.selected td {
  background: #eff6ff;
}
.list .empty {
  color: var(--muted);
  text-align: center;
  padding: 24px;
}
.detail-error {
  margin-top: 16px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
