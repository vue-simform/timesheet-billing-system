<script setup lang="ts">
import { computed, onMounted } from 'vue';
import AppIcon from '@/components/AppIcon.vue';
import SubmissionReview from '@/components/SubmissionReview.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { useApprovalsStore } from '@/stores/approvals';
import { useAuthStore } from '@/stores/auth';
import type { ReviewStatus, TeamSubmission } from '@/types/submissions';
import { formatDateTime, formatHours as fmt, formatWeek } from '@/utils/dates';

const TABS: { status: ReviewStatus; label: string; empty: string }[] = [
  { status: 'SUBMITTED', label: 'Waiting for you', empty: 'Nothing is waiting for your approval.' },
  { status: 'APPROVED', label: 'Approved', empty: 'No approved weeks yet.' },
  { status: 'REJECTED', label: 'Sent back', empty: 'No weeks have been sent back.' },
];

const approvals = useApprovalsStore();
const auth = useAuthStore();
const tz = computed(() => auth.user?.timezone ?? 'UTC');
const isPending = computed(() => approvals.status === 'SUBMITTED');
const activeTab = computed(() => TABS.find((t) => t.status === approvals.status) ?? TABS[0]);

function when(s: TeamSubmission) {
  const at = isPending.value ? s.submittedAt : s.decidedAt;
  return at ? formatDateTime(at, tz.value) : '–';
}

function billablePct(s: TeamSubmission) {
  return s.totalHours > 0 ? Math.round((s.billableHours / s.totalHours) * 100) : 0;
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
  <header class="page-header">
    <div>
      <h1>Approvals</h1>
      <p>Weekly timesheets from your direct reports. Check the hours, then approve or send back with a reason.</p>
    </div>
  </header>

  <section class="card">
    <div class="tabs" role="tablist" aria-label="Filter by status">
      <button
        v-for="t in TABS"
        :key="t.status"
        type="button"
        role="tab"
        class="tab"
        :class="{ active: approvals.status === t.status }"
        :aria-selected="approvals.status === t.status"
        @click="selectTab(t.status)"
      >
        {{ t.label }}
        <span v-if="approvals.status === t.status && !approvals.listLoading" class="count">{{ approvals.list.length }}</span>
      </button>
    </div>

    <p v-if="approvals.listError" class="form-error list-error" role="alert">{{ approvals.listError }}</p>

    <div class="table-wrap" :aria-busy="approvals.listLoading">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Team member</th>
            <th scope="col">Week</th>
            <th scope="col" class="num">Hours</th>
            <th scope="col">Billable</th>
            <th scope="col">{{ isPending ? 'Submitted' : 'Decided' }}</th>
            <th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in approvals.list" :key="s.id" :class="{ selected: approvals.detail?.submission.id === s.id }">
            <td>
              <span class="person">
                <UserAvatar :id="s.user.id" :name="s.user.name" small />
                <span class="person-name">{{ s.user.name }}</span>
              </span>
            </td>
            <td class="num">{{ formatWeek(s.weekStart) }}</td>
            <td class="num strong">{{ fmt(s.totalHours) }} h</td>
            <td>
              <span class="billable">
                <span class="mini-meter" aria-hidden="true"><span :style="{ width: `${billablePct(s)}%` }" /></span>
                <span class="num">{{ fmt(s.billableHours) }} h</span>
                <span class="muted num">({{ billablePct(s) }}%)</span>
              </span>
            </td>
            <td class="muted">{{ when(s) }}</td>
            <td class="num">
              <button
                type="button"
                :class="{ primary: isPending }"
                :disabled="approvals.detailLoading"
                @click="approvals.open(s.id)"
              >
                {{ isPending ? 'Review' : 'View' }}
              </button>
            </td>
          </tr>
          <tr v-if="approvals.list.length === 0 && !approvals.listLoading">
            <td colspan="6" class="empty-state">
              <AppIcon v-if="isPending" name="check-circle" :size="28" class="empty-icon" />
              {{ activeTab.empty }}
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
.tabs {
  display: flex;
  gap: 4px;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
}

.tab {
  position: relative;
  padding: 14px 10px;
  border: none;
  border-radius: 0;
  background: none;
  box-shadow: none;
  color: var(--muted);
  font-weight: 600;
}

.tab:hover:not(:disabled) {
  background: none;
  color: var(--text-2);
}

.tab.active {
  color: var(--accent);
}

.tab.active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: var(--accent);
}

.count {
  min-width: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 0.72rem;
  line-height: 18px;
}

.list-error {
  margin: 16px;
}

.person {
  display: flex;
  align-items: center;
  gap: 10px;
}

.person-name {
  font-weight: 600;
}

.strong {
  font-weight: 650;
}

.billable {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.mini-meter {
  display: block;
  width: 56px;
  height: 4px;
  border-radius: 2px;
  background: #eaecf0;
  overflow: hidden;
}

.mini-meter span {
  display: block;
  height: 100%;
  background: var(--ok);
}

.data-table tr.selected td {
  background: var(--accent-soft);
}

.empty-icon {
  display: block;
  margin: 0 auto 8px;
  color: var(--ok);
}

.detail-error {
  margin-top: 16px;
}
</style>
