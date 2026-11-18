<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useApprovalsStore } from '@/stores/approvals';
import { useAuthStore } from '@/stores/auth';
import { AUDIT_LABELS, STATUS_LABELS, type AuditEvent, type SubmissionDetail } from '@/types/submissions';
import { apiErrorMessage } from '@/utils/apiError';
import { formatDateTime, formatDay, formatHours as fmt, formatWeek, weekDays } from '@/utils/dates';

const REASON_MIN = 3;
const REASON_MAX = 500;

const props = defineProps<{ detail: SubmissionDetail }>();
const emit = defineEmits<{ close: [] }>();

const approvals = useApprovalsStore();
const auth = useAuthStore();
const tz = computed(() => auth.user?.timezone ?? 'UTC');

const busy = ref(false);
const error = ref<string | null>(null);
const showReject = ref(false);
const reason = ref('');

const sub = computed(() => props.detail.submission);
const days = computed(() => weekDays(sub.value.weekStart));
const canApprove = computed(() => sub.value.status === 'SUBMITTED');
const canReject = computed(() => sub.value.status === 'SUBMITTED' || sub.value.status === 'APPROVED');
const reasonValid = computed(() => {
  const r = reason.value.trim();
  return r.length >= REASON_MIN && r.length <= REASON_MAX;
});

// Reset the form whenever a different week is opened.
watch(
  () => sub.value.id,
  () => {
    showReject.value = false;
    reason.value = '';
    error.value = null;
  },
);

interface GridRow {
  key: string;
  project: string;
  task: string;
  cells: Map<string, { hours: number; billable: boolean; note: string | null }>;
  total: number;
}

// Project/task rows x 7 days, built once per detail load.
const grid = computed(() => {
  const rows = new Map<string, GridRow>();
  const dayTotals = new Map<string, number>();
  for (const e of props.detail.entries) {
    const key = `${e.project.id}:${e.task.id}`;
    let row = rows.get(key);
    if (!row) {
      row = { key, project: e.project.name, task: e.task.name, cells: new Map(), total: 0 };
      rows.set(key, row);
    }
    row.cells.set(e.workDate, { hours: e.hours, billable: e.billable, note: e.note });
    row.total += e.hours;
    dayTotals.set(e.workDate, (dayTotals.get(e.workDate) ?? 0) + e.hours);
  }
  const sorted = [...rows.values()].sort((a, b) => `${a.project} ${a.task}`.localeCompare(`${b.project} ${b.task}`));
  const total = sorted.reduce((s, r) => s + r.total, 0);
  const billable = props.detail.entries.filter((e) => e.billable).reduce((s, e) => s + e.hours, 0);
  return { rows: sorted, dayTotals, total, billable };
});

type EntrySnap = { hours?: number; workDate?: string };

function snap(value: unknown): EntrySnap | null {
  return value && typeof value === 'object' ? (value as EntrySnap) : null;
}

// One readable line per audit event; values are rendered as text (never v-html).
function describe(ev: AuditEvent): string | null {
  const after = ev.after ?? {};
  switch (ev.action) {
    case 'SUBMIT':
      return typeof after.totalHours === 'number' ? `${fmt(after.totalHours)} h in ${String(after.entryCount)} entries` : null;
    case 'REJECT':
      return typeof after.reason === 'string' ? `“${after.reason}”` : null;
    case 'ENTRY_EDIT_AFTER_SUBMIT': {
      const b = snap(ev.before?.entry);
      const a = snap(after.entry);
      const on = (e: EntrySnap) => (e.workDate ? ` on ${formatDay(e.workDate)}` : '');
      if (!b && a) return `Added ${fmt(a.hours ?? 0)} h${on(a)}`;
      if (b && !a) return `Removed ${fmt(b.hours ?? 0)} h${on(b)}`;
      if (b && a) return `Changed ${fmt(b.hours ?? 0)} h${on(b)} → ${fmt(a.hours ?? 0)} h${on(a)}`;
      return null;
    }
    default:
      return null;
  }
}

async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await action();
    showReject.value = false;
    reason.value = '';
  } catch (err) {
    error.value = apiErrorMessage(err);
  } finally {
    busy.value = false;
  }
}

const onApprove = () => run(() => approvals.approve(sub.value.id));
const onReject = () => {
  if (reasonValid.value) void run(() => approvals.reject(sub.value.id, reason.value.trim()));
};
</script>

<template>
  <section class="card review" aria-labelledby="review-title">
    <header class="review-header">
      <div>
        <h2 id="review-title">
          {{ sub.user.name }}
          <span class="status-badge" :data-status="sub.status">{{ STATUS_LABELS[sub.status] }}</span>
        </h2>
        <p class="muted">Week of {{ formatWeek(sub.weekStart) }}</p>
      </div>
      <button type="button" aria-label="Close review" @click="emit('close')">Close</button>
    </header>

    <p v-if="sub.status === 'REJECTED' && sub.reason" class="banner rejected">
      Sent back by {{ sub.decidedBy?.name }}: <em>“{{ sub.reason }}”</em>
    </p>
    <p v-if="sub.status === 'DRAFT'" class="banner info">
      The contributor changed this week after submitting it. It will be back here when they resubmit.
    </p>

    <div class="grid-wrap">
      <table class="grid">
        <thead>
          <tr>
            <th scope="col" class="task-col">Project / task</th>
            <th v-for="d in days" :key="d" scope="col">{{ formatDay(d) }}</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in grid.rows" :key="r.key">
            <th scope="row" class="task-col">
              <span class="project-name">{{ r.project }}</span>
              <span class="muted">{{ r.task }}</span>
            </th>
            <td
              v-for="d in days"
              :key="d"
              :class="{ nonbillable: r.cells.get(d)?.billable === false }"
              :title="r.cells.get(d)?.note ?? undefined"
            >
              {{ r.cells.has(d) ? fmt(r.cells.get(d)!.hours) : '' }}
            </td>
            <td class="total">{{ fmt(r.total) }}</td>
          </tr>
          <tr v-if="grid.rows.length === 0">
            <td :colspan="9" class="empty">No hours logged this week.</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" class="task-col">Day total</th>
            <td v-for="d in days" :key="d" :class="{ over: (grid.dayTotals.get(d) ?? 0) > 12 }">
              {{ fmt(grid.dayTotals.get(d) ?? 0) }}
            </td>
            <td class="total">{{ fmt(grid.total) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <p class="muted summary">{{ fmt(grid.total) }} h total · {{ fmt(grid.billable) }} h billable · non-billable cells in italics</p>

    <p v-if="error" class="form-error" role="alert">{{ error }}</p>

    <div v-if="canApprove || canReject" class="actions">
      <button v-if="canApprove" type="button" class="primary" :disabled="busy" @click="onApprove">
        {{ busy && !showReject ? 'Approving…' : 'Approve week' }}
      </button>
      <button v-if="canReject && !showReject" type="button" :disabled="busy" @click="showReject = true">
        {{ sub.status === 'APPROVED' ? 'Reopen (reject)…' : 'Reject…' }}
      </button>
    </div>

    <form v-if="showReject" class="reject-form" novalidate @submit.prevent="onReject">
      <label class="field">
        <span>Reason for the contributor</span>
        <textarea v-model="reason" rows="2" :maxlength="REASON_MAX" required placeholder="What should they fix?" />
      </label>
      <div class="actions">
        <button type="submit" class="danger" :disabled="busy || !reasonValid">{{ busy ? 'Rejecting…' : 'Reject week' }}</button>
        <button type="button" :disabled="busy" @click="showReject = false">Cancel</button>
      </div>
    </form>

    <h3>History</h3>
    <ol class="audit">
      <li v-for="ev in detail.audit" :key="ev.id">
        <time :datetime="ev.createdAt">{{ formatDateTime(ev.createdAt, tz) }}</time>
        <span><strong>{{ AUDIT_LABELS[ev.action] }}</strong> by {{ ev.actor.name }}</span>
        <span v-if="describe(ev)" class="muted">{{ describe(ev) }}</span>
      </li>
      <li v-if="detail.audit.length === 0" class="muted">No events yet.</li>
    </ol>
  </section>
</template>

<style scoped>
.review {
  margin-top: 16px;
}
.review-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}
h2 {
  margin: 0;
  font-size: 1.2rem;
  display: flex;
  align-items: center;
  gap: 10px;
}
h3 {
  margin: 20px 0 8px;
  font-size: 1rem;
}
.review-header .muted {
  margin: 4px 0 12px;
}
.banner {
  padding: 10px 12px;
  border-radius: 6px;
  margin: 0 0 12px;
}
.info {
  background: #eff6ff;
  color: #1e40af;
}
.rejected {
  background: #fee2e2;
  color: #991b1b;
}
.grid-wrap {
  overflow-x: auto;
}
.grid {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}
.grid th,
.grid td {
  border-bottom: 1px solid var(--border);
  padding: 6px;
  text-align: center;
  white-space: nowrap;
}
.grid thead th {
  font-weight: 600;
  color: var(--muted);
}
.grid .task-col {
  text-align: left;
  min-width: 200px;
}
.project-name {
  display: block;
  font-weight: 600;
}
.nonbillable {
  font-style: italic;
  color: var(--muted);
}
.total,
tfoot th,
tfoot td {
  font-weight: 600;
}
tfoot th,
tfoot td {
  border-bottom: none;
}
.over {
  color: #b45309;
}
.grid .empty {
  color: var(--muted);
  padding: 24px;
}
.summary {
  font-size: 0.85rem;
}
.actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.reject-form {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
button.danger {
  background: #b91c1c;
  border-color: #b91c1c;
  color: #fff;
  font-weight: 600;
}
.audit {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 0.9rem;
}
.audit li {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}
.audit time {
  color: var(--muted);
  min-width: 150px;
}
.status-badge {
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  background: #f3f4f6;
  color: var(--muted);
}
.status-badge[data-status='SUBMITTED'] {
  background: #dbeafe;
  color: #1e40af;
}
.status-badge[data-status='APPROVED'] {
  background: #dcfce7;
  color: #166534;
}
.status-badge[data-status='REJECTED'] {
  background: #fee2e2;
  color: #991b1b;
}
</style>
