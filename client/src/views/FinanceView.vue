<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import axios from 'axios';
import AppIcon from '@/components/AppIcon.vue';
import StatusBadge from '@/components/StatusBadge.vue';
import { useAuthStore } from '@/stores/auth';
import { useLocksStore, type MonthRow } from '@/stores/locks';
import type { PendingWeeks, PeriodLock } from '@/types/locks';
import { apiErrorMessage } from '@/utils/apiError';
import { formatDateTime, formatHours as fmt, formatMonth, formatWeek, todayIn } from '@/utils/dates';

const REASON_MIN = 3;
const REASON_MAX = 500;

const auth = useAuthStore();
const locks = useLocksStore();

const userTz = computed(() => auth.user?.timezone ?? 'UTC');
const thisYear = computed(() => Number(todayIn(userTz.value).slice(0, 4)));
const thisMonth = computed(() => todayIn(userTz.value).slice(0, 7));

// One action panel at a time: lock (with a preview of pending weeks) or unlock (with a reason).
type Panel = { kind: 'lock'; month: string } | { kind: 'unlock'; month: string; lock: PeriodLock };
const panel = ref<Panel | null>(null);
const preview = ref<PendingWeeks | null>(null);
const previewLoading = ref(false);
const reason = ref('');
const busy = ref(false);
const actionError = ref<string | null>(null);
// Result of the last lock: the server's final list of weeks that were still pending.
const lastLocked = ref<{ month: string; pending: PendingWeeks } | null>(null);
let previewRequest: AbortController | null = null;

const reasonLength = computed(() => reason.value.trim().length);
const reasonValid = computed(() => reasonLength.value >= REASON_MIN && reasonLength.value <= REASON_MAX);
const lockedCount = computed(() => locks.months.filter((m) => m.active).length);

function goToYear(y: number) {
  closePanel();
  lastLocked.value = null;
  void locks.loadYear(y);
}

function closePanel() {
  previewRequest?.abort();
  panel.value = null;
  preview.value = null;
  reason.value = '';
  actionError.value = null;
}

async function openLock(month: string) {
  closePanel();
  lastLocked.value = null;
  panel.value = { kind: 'lock', month };
  const controller = new AbortController();
  previewRequest = controller;
  previewLoading.value = true;
  try {
    preview.value = await locks.fetchPending(month, controller.signal);
  } catch (err) {
    if (!axios.isCancel(err)) actionError.value = apiErrorMessage(err);
  } finally {
    if (previewRequest === controller) {
      previewLoading.value = false;
      previewRequest = null;
    }
  }
}

function openUnlock(row: MonthRow) {
  if (!row.active) return;
  closePanel();
  lastLocked.value = null;
  panel.value = { kind: 'unlock', month: row.month, lock: row.active };
}

async function confirmLock() {
  if (panel.value?.kind !== 'lock' || busy.value) return;
  const { month } = panel.value;
  busy.value = true;
  actionError.value = null;
  try {
    const result = await locks.lock(month);
    closePanel();
    lastLocked.value = { month, pending: result };
  } catch (err) {
    actionError.value = apiErrorMessage(err);
    // 409: someone else locked it meanwhile; show the current state.
    if (axios.isAxiosError(err) && err.response?.status === 409 && locks.year !== null) void locks.loadYear(locks.year);
  } finally {
    busy.value = false;
  }
}

async function confirmUnlock() {
  if (panel.value?.kind !== 'unlock' || busy.value || !reasonValid.value) return;
  busy.value = true;
  actionError.value = null;
  try {
    await locks.unlock(panel.value.lock.id, reason.value.trim());
    closePanel();
  } catch (err) {
    actionError.value = apiErrorMessage(err);
    if (axios.isAxiosError(err) && err.response?.status === 409 && locks.year !== null) void locks.loadYear(locks.year);
  } finally {
    busy.value = false;
  }
}

onMounted(() => {
  void locks.loadYear(locks.year ?? thisYear.value);
});
</script>

<template>
  <header class="page-header">
    <div>
      <h1>Period locks</h1>
      <p>Lock a month once it has been invoiced. After that, no one can create, edit or delete entries dated in it.</p>
    </div>
    <nav v-if="locks.year !== null" class="year-nav" aria-label="Year navigation">
      <button type="button" class="icon-only" title="Previous year" @click="goToYear(locks.year - 1)">
        <AppIcon name="chevron-left" />
        <span class="sr-only">Previous year</span>
      </button>
      <span class="year-label num"><AppIcon name="calendar" :size="16" /> {{ locks.year }}</span>
      <button type="button" class="icon-only" title="Next year" @click="goToYear(locks.year + 1)">
        <AppIcon name="chevron-right" />
        <span class="sr-only">Next year</span>
      </button>
      <button type="button" :disabled="locks.year === thisYear" @click="goToYear(thisYear)">This year</button>
    </nav>
  </header>

  <p v-if="locks.error" class="form-error spaced" role="alert">{{ locks.error }}</p>

  <div v-if="lastLocked" class="banner ok" role="status">
    <AppIcon name="lock" />
    <div class="banner-body">
      <strong>{{ formatMonth(lastLocked.month) }} is locked</strong>
      <p v-if="lastLocked.pending.pendingTotal === 0">Every week with hours in this month was approved.</p>
      <template v-else>
        <p>
          {{ lastLocked.pending.pendingTotal }} week{{ lastLocked.pending.pendingTotal === 1 ? ' was' : 's were' }} not approved
          yet. Their days in {{ formatMonth(lastLocked.month) }} can no longer change; managers can still approve them.
        </p>
      </template>
    </div>
    <button type="button" class="link" @click="lastLocked = null">Dismiss</button>
  </div>

  <section class="card">
    <div class="card-head">
      <h2>Months in {{ locks.year }}</h2>
      <span class="muted">{{ lockedCount }} of 12 locked</span>
    </div>
    <div class="table-wrap" :aria-busy="locks.loading">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Status</th>
            <th scope="col">Details</th>
            <th scope="col" class="actions-col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in locks.months" :key="row.month" :class="{ current: row.month === thisMonth, selected: panel?.month === row.month }">
            <th scope="row" class="month-col">
              {{ formatMonth(row.month) }}
              <span v-if="row.month === thisMonth" class="muted current-tag">current</span>
            </th>
            <td>
              <span class="badge" :data-status="row.active ? 'LOCKED' : 'OPEN'">{{ row.active ? 'Locked' : 'Open' }}</span>
            </td>
            <td>
              <div class="details">
                <span v-if="row.active">
                  Locked by {{ row.active.lockedBy.name }} · {{ formatDateTime(row.active.lockedAt, userTz) }}
                </span>
                <span v-else class="muted">Entries can be changed</span>
                <span v-for="h in row.history" :key="h.id" class="history muted">
                  <AppIcon name="unlock" :size="13" />
                  Unlocked by {{ h.unlockedBy?.name }} · {{ h.unlockedAt ? formatDateTime(h.unlockedAt, userTz) : '' }}:
                  “{{ h.unlockReason }}”
                </span>
              </div>
            </td>
            <td class="actions-col">
              <button v-if="row.active" type="button" class="danger-outline" :disabled="busy" @click="openUnlock(row)">
                <AppIcon name="unlock" :size="16" /> Unlock…
              </button>
              <button v-else type="button" :disabled="busy" @click="openLock(row.month)">
                <AppIcon name="lock" :size="16" /> {{ row.history.length ? 'Lock again…' : 'Lock…' }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <!-- Lock: preview of weeks still pending, then confirm -->
  <section v-if="panel?.kind === 'lock'" class="card action-panel" aria-labelledby="lock-title">
    <div class="card-head">
      <h2 id="lock-title">Lock {{ formatMonth(panel.month) }}?</h2>
      <button type="button" class="icon-only" title="Close" @click="closePanel">
        <AppIcon name="x" />
        <span class="sr-only">Close</span>
      </button>
    </div>
    <div class="card-body">
      <p>
        Nobody will be able to add, change or remove entries dated in {{ formatMonth(panel.month) }}, through the app or
        directly in the database. Submissions and approvals keep working.
      </p>

      <p v-if="previewLoading" class="muted">Checking for weeks that aren't approved yet…</p>
      <template v-else-if="preview">
        <div v-if="preview.pendingTotal === 0" class="banner ok">
          <AppIcon name="check-circle" />
          <div class="banner-body">Every week with hours in this month is approved.</div>
        </div>
        <template v-else>
          <div class="banner warn">
            <AppIcon name="alert" />
            <div class="banner-body">
              <strong>{{ preview.pendingTotal }} week{{ preview.pendingTotal === 1 ? ' is' : 's are' }} not approved yet</strong>
              <p>You can still lock. These hours will be invoiced as they are now.</p>
            </div>
          </div>
          <div class="table-wrap pending">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">Person</th>
                  <th scope="col">Week</th>
                  <th scope="col">Status</th>
                  <th scope="col" class="num">Hours in month</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="w in preview.pendingWeeks" :key="w.user.id + w.weekStart">
                  <td>{{ w.user.name }}</td>
                  <td class="num">{{ formatWeek(w.weekStart) }}</td>
                  <td><StatusBadge :status="w.status" /></td>
                  <td class="num">{{ fmt(w.hoursInMonth) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="preview.pendingTotal > preview.pendingWeeks.length" class="muted">
            Showing the first {{ preview.pendingWeeks.length }} of {{ preview.pendingTotal }}.
          </p>
        </template>
      </template>

      <p v-if="actionError" class="form-error" role="alert">{{ actionError }}</p>

      <div class="panel-actions">
        <button type="button" class="ghost" :disabled="busy" @click="closePanel">Cancel</button>
        <button type="button" class="primary" :disabled="busy || previewLoading" @click="confirmLock">
          <AppIcon name="lock" :size="16" />
          {{ busy ? 'Locking…' : `Lock ${formatMonth(panel.month)}` }}
        </button>
      </div>
    </div>
  </section>

  <!-- Unlock: reason required, recorded in the audit log -->
  <section v-if="panel?.kind === 'unlock'" class="card action-panel" aria-labelledby="unlock-title">
    <div class="card-head">
      <h2 id="unlock-title">Unlock {{ formatMonth(panel.month) }}?</h2>
      <button type="button" class="icon-only" title="Close" @click="closePanel">
        <AppIcon name="x" />
        <span class="sr-only">Close</span>
      </button>
    </div>
    <form class="card-body" novalidate @submit.prevent="confirmUnlock">
      <p>Entries in this month become editable again until you lock it again. The reason is kept in the audit log.</p>
      <label class="field">
        <span>Why are you unlocking it?</span>
        <textarea
          v-model="reason"
          rows="3"
          :maxlength="REASON_MAX"
          required
          placeholder="e.g. Client disputed invoice #1042; Asha's hours on the 14th need correcting"
        />
        <span class="hint">{{ reasonLength }} / {{ REASON_MAX }}</span>
      </label>
      <p v-if="actionError" class="form-error" role="alert">{{ actionError }}</p>
      <div class="panel-actions">
        <button type="button" class="ghost" :disabled="busy" @click="closePanel">Cancel</button>
        <button type="submit" class="danger" :disabled="busy || !reasonValid">
          <AppIcon name="unlock" :size="16" />
          {{ busy ? 'Unlocking…' : 'Unlock' }}
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.year-nav {
  display: flex;
  align-items: center;
  gap: 6px;
}

.year-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 90px;
  justify-content: center;
  padding: 7px 12px;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--text-2);
}

.year-label svg {
  color: var(--muted);
}

.spaced {
  margin-bottom: 16px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
}

.card-head h2 {
  margin: 0;
  font-size: 1rem;
}

.month-col {
  text-align: left;
  font-weight: 600;
  white-space: nowrap;
}

.current-tag {
  margin-left: 6px;
  font-size: 0.75rem;
  font-weight: 500;
}

tr.selected th,
tr.selected td {
  background: var(--accent-soft);
}

.details {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.history {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.8rem;
}

.actions-col {
  text-align: right;
  width: 1%;
  white-space: nowrap;
}

.action-panel {
  margin-top: 20px;
}

.action-panel .card-body > p:first-child {
  margin-top: 0;
}

.pending {
  max-height: 320px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  margin-bottom: 12px;
}

.panel-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>
