<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppIcon, { type IconName } from '@/components/AppIcon.vue';
import StatusBadge from '@/components/StatusBadge.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { useApprovalsStore } from '@/stores/approvals';
import { useAuthStore } from '@/stores/auth';
import { AUDIT_LABELS, type AuditAction, type AuditEvent, type SubmissionDetail } from '@/types/submissions';
import { apiErrorMessage } from '@/utils/apiError';
import {
  formatDateTime,
  formatDay,
  formatDayMonth,
  formatHours as fmt,
  formatMonth,
  formatWeek,
  formatWeekday,
  isWeekend,
  weekDays,
} from '@/utils/dates';
import { colorFor } from '@/utils/identity';

const REASON_MIN = 3;
const REASON_MAX = 500;
const DAY_WARN_HOURS = 12;

const AUDIT_ICONS: Record<AuditAction, IconName> = {
  SUBMIT: 'send',
  APPROVE: 'check',
  REJECT: 'undo',
  LOCK: 'lock',
  UNLOCK: 'unlock',
  RELOCK: 'lock',
  ENTRY_EDIT_AFTER_SUBMIT: 'pencil',
};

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
const reasonLength = computed(() => reason.value.trim().length);
const reasonValid = computed(() => reasonLength.value >= REASON_MIN && reasonLength.value <= REASON_MAX);

// Days of this week in a month Finance has locked: if the week is sent back, the contributor can't change them.
const isLocked = (d: string) => props.detail.lockedMonths.includes(d.slice(0, 7));
const lockedDays = computed(() => days.value.filter(isLocked));
const allLocked = computed(() => lockedDays.value.length === days.value.length);
const lockedMonthNames = computed(() => props.detail.lockedMonths.map((m) => formatMonth(m)).join(' and '));
const lockedRange = computed(() => {
  const ds = lockedDays.value;
  if (ds.length === 0) return '';
  return ds.length === 1 ? formatDayMonth(ds[0]) : `${formatDayMonth(ds[0])} – ${formatDayMonth(ds[ds.length - 1])}`;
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
  projectId: string;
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
      row = { key, projectId: e.project.id, project: e.project.name, task: e.task.name, cells: new Map(), total: 0 };
      rows.set(key, row);
    }
    row.cells.set(e.workDate, { hours: e.hours, billable: e.billable, note: e.note });
    row.total += e.hours;
    dayTotals.set(e.workDate, (dayTotals.get(e.workDate) ?? 0) + e.hours);
  }
  const sorted = [...rows.values()].sort((a, b) => `${a.project} ${a.task}`.localeCompare(`${b.project} ${b.task}`));
  const total = sorted.reduce((s, r) => s + r.total, 0);
  const billable = props.detail.entries.filter((e) => e.billable).reduce((s, e) => s + e.hours, 0);
  const longDays = [...dayTotals.values()].filter((h) => h > DAY_WARN_HOURS).length;
  return { rows: sorted, dayTotals, total, billable, longDays };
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
      <div class="who">
        <UserAvatar :id="sub.user.id" :name="sub.user.name" />
        <div>
          <h2 id="review-title">
            {{ sub.user.name }}
            <StatusBadge :status="sub.status" />
          </h2>
          <p class="muted">Week of {{ formatWeek(sub.weekStart) }}</p>
        </div>
      </div>
      <button type="button" class="ghost icon-only" title="Close review" @click="emit('close')">
        <AppIcon name="x" />
        <span class="sr-only">Close review</span>
      </button>
    </header>

    <div class="review-body">
      <dl class="totals">
        <div>
          <dt>Total</dt>
          <dd class="num">{{ fmt(grid.total) }} h</dd>
        </div>
        <div>
          <dt>Billable</dt>
          <dd class="num">{{ fmt(grid.billable) }} h</dd>
        </div>
        <div>
          <dt>Non-billable</dt>
          <dd class="num">{{ fmt(grid.total - grid.billable) }} h</dd>
        </div>
        <div>
          <dt>Days over {{ DAY_WARN_HOURS }} h</dt>
          <dd class="num" :class="{ warn: grid.longDays > 0 }">{{ grid.longDays }}</dd>
        </div>
      </dl>

      <div v-if="sub.status === 'REJECTED' && sub.reason" class="banner danger">
        <AppIcon name="undo" />
        <div class="banner-body">
          <strong>Sent back by {{ sub.decidedBy?.name }}</strong>
          <p>“{{ sub.reason }}”</p>
        </div>
      </div>
      <div v-if="sub.status === 'DRAFT'" class="banner info">
        <AppIcon name="pencil" />
        <div class="banner-body">
          The contributor changed this week after submitting it. It will come back to you when they resubmit.
        </div>
      </div>

      <div class="table-wrap grid-box">
        <table class="grid">
          <thead>
            <tr>
              <th scope="col" class="task-col">Project / task</th>
              <th v-for="d in days" :key="d" scope="col" :class="{ weekend: isWeekend(d), locked: isLocked(d) }">
                <span class="dow">{{ formatWeekday(d) }}</span>
                <span class="dom">{{ formatDayMonth(d) }}</span>
                <span v-if="isLocked(d)" class="badge lock-badge" data-status="LOCKED">Locked</span>
              </th>
              <th scope="col" class="total-col">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in grid.rows" :key="r.key">
              <th scope="row" class="task-col">
                <span class="task-cell">
                  <span class="project-dot" :style="{ background: colorFor(r.projectId) }" aria-hidden="true" />
                  <span class="task-text">
                    <span class="project-name">{{ r.project }}</span>
                    <span class="task-name">{{ r.task }}</span>
                  </span>
                </span>
              </th>
              <td
                v-for="d in days"
                :key="d"
                class="num"
                :class="{ nonbillable: r.cells.get(d)?.billable === false, weekend: isWeekend(d) }"
                :title="r.cells.get(d)?.note ?? undefined"
              >
                {{ r.cells.has(d) ? fmt(r.cells.get(d)!.hours) : '' }}
                <span v-if="r.cells.get(d)?.note" class="note-dot" aria-hidden="true" />
              </td>
              <td class="total-col num">{{ fmt(r.total) }}</td>
            </tr>
            <tr v-if="grid.rows.length === 0">
              <td :colspan="9" class="empty-state">No hours logged this week.</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" class="task-col">Day total</th>
              <td
                v-for="d in days"
                :key="d"
                class="num"
                :class="{ over: (grid.dayTotals.get(d) ?? 0) > DAY_WARN_HOURS }"
              >
                {{ (grid.dayTotals.get(d) ?? 0) > 0 ? fmt(grid.dayTotals.get(d)!) : '–' }}
              </td>
              <td class="total-col num">{{ fmt(grid.total) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p class="legend muted">Striped cells are non-billable. Hover a cell with a dot to read the note.</p>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <div v-if="(canApprove || canReject) && !showReject" class="actions">
        <button v-if="canApprove" type="button" class="primary" :disabled="busy" @click="onApprove">
          <AppIcon name="check" :size="16" />
          {{ busy ? 'Approving…' : 'Approve week' }}
        </button>
        <button v-if="canReject" type="button" class="danger-outline" :disabled="busy" @click="showReject = true">
          <AppIcon name="undo" :size="16" />
          {{ sub.status === 'APPROVED' ? 'Reopen week…' : 'Send back…' }}
        </button>
      </div>

      <form v-if="showReject" class="reject-form" novalidate @submit.prevent="onReject">
        <label class="field">
          <span>{{ sub.status === 'APPROVED' ? 'Why are you reopening this week?' : 'What needs to change?' }}</span>
          <textarea
            v-model="reason"
            rows="3"
            :maxlength="REASON_MAX"
            required
            placeholder="e.g. Tuesday's 10 h on Atlas should be split with Beacon"
          />
          <span class="hint">
            {{ sub.user.name }} will see this message. {{ reasonLength }} / {{ REASON_MAX }}
          </span>
        </label>
        <div v-if="lockedDays.length" class="banner warn">
          <AppIcon name="lock" />
          <div class="banner-body">
            <template v-if="allLocked">
              <strong>This whole week is in {{ lockedMonthNames }}, which Finance has locked</strong>
              <p>
                {{ sub.user.name }} won't be able to change any of these hours unless Finance unlocks the month. They can
                only resubmit the week as it is.
              </p>
            </template>
            <template v-else>
              <strong>{{ lockedRange }} {{ lockedDays.length === 1 ? 'is' : 'are' }} in {{ lockedMonthNames }}, which Finance has locked</strong>
              <p>{{ sub.user.name }} can change only the other days unless Finance unlocks the month.</p>
            </template>
          </div>
        </div>
        <div class="actions">
          <button type="submit" class="danger" :disabled="busy || !reasonValid">
            {{ busy ? 'Sending…' : sub.status === 'APPROVED' ? 'Reopen week' : 'Send back' }}
          </button>
          <button type="button" :disabled="busy" @click="showReject = false">Cancel</button>
        </div>
      </form>

      <h3>History</h3>
      <ol class="timeline">
        <li v-for="ev in detail.audit" :key="ev.id" :data-action="ev.action">
          <span class="tl-icon"><AppIcon :name="AUDIT_ICONS[ev.action]" :size="14" /></span>
          <div class="tl-body">
            <span>
              <strong>{{ AUDIT_LABELS[ev.action] }}</strong> by {{ ev.actor.name }}
            </span>
            <span v-if="describe(ev)" class="tl-detail">{{ describe(ev) }}</span>
            <time class="tl-time" :datetime="ev.createdAt">{{ formatDateTime(ev.createdAt, tz) }}</time>
          </div>
        </li>
        <li v-if="detail.audit.length === 0" class="muted">No events yet.</li>
      </ol>
    </div>
  </section>
</template>

<style scoped>
.review {
  margin-top: 20px;
}

.review-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding: 18px 24px;
  border-bottom: 1px solid var(--border);
}

.who {
  display: flex;
  align-items: center;
  gap: 12px;
}

h2 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 650;
  display: flex;
  align-items: center;
  gap: 10px;
}

.who p {
  margin: 2px 0 0;
  font-size: 0.875rem;
}

.review-body {
  padding: 20px 24px 24px;
}

.totals {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin: 0 0 20px;
}

.totals div {
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}

.totals dt {
  font-size: 0.78rem;
  color: var(--muted);
}

.totals dd {
  margin: 2px 0 0;
  font-size: 1.25rem;
  font-weight: 650;
}

.totals dd.warn {
  color: var(--warn);
}

.grid-box {
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.grid {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}

.grid th,
.grid td {
  position: relative;
  border-bottom: 1px solid var(--border);
  padding: 9px 8px;
  text-align: center;
  white-space: nowrap;
}

.grid thead th {
  background: var(--surface-2);
  color: var(--muted);
  font-weight: 600;
}

.grid thead th.weekend {
  background: #f2f3f5;
}

.grid thead th.locked {
  background: var(--locked-soft);
}

.lock-badge {
  display: inline-flex;
  margin-top: 4px;
  padding: 0 7px;
  font-size: 0.68rem;
}

.dow {
  display: block;
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.dom {
  display: block;
  color: var(--text-2);
}

.grid .task-col {
  text-align: left;
  min-width: 220px;
  padding-left: 16px;
}

.task-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.project-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 2px;
}

.task-text {
  display: flex;
  flex-direction: column;
}

.project-name {
  font-weight: 600;
}

.task-name {
  font-size: 0.8rem;
  font-weight: 400;
  color: var(--muted);
}

.weekend {
  background: #fafafb;
}

.grid td.nonbillable {
  background: repeating-linear-gradient(-45deg, #f6f7f9, #f6f7f9 4px, #eceef2 4px, #eceef2 8px);
  color: var(--text-2);
}

.note-dot {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warn);
}

.grid .total-col {
  font-weight: 650;
  padding-right: 16px;
}

.grid tfoot th,
.grid tfoot td {
  background: var(--surface-2);
  font-weight: 650;
  border-bottom: none;
}

.grid tfoot td.over {
  color: var(--warn);
  background: var(--warn-soft);
}

.grid td.empty-state {
  padding: 32px 16px;
}

.legend {
  margin: 8px 0 16px;
  font-size: 0.78rem;
}

.actions {
  display: flex;
  gap: 8px;
}

.reject-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 1px solid #fecdca;
  border-radius: var(--radius);
  background: var(--danger-soft);
}

h3 {
  margin: 28px 0 12px;
  font-size: 0.95rem;
  font-weight: 650;
}

.timeline {
  list-style: none;
  margin: 0;
  padding: 0;
}

.timeline li {
  position: relative;
  display: flex;
  gap: 12px;
  padding-bottom: 16px;
}

/* Vertical line joining the event icons. */
.timeline li:not(:last-child)::before {
  content: '';
  position: absolute;
  left: 13px;
  top: 28px;
  bottom: 0;
  width: 2px;
  background: var(--border);
}

.tl-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #f2f4f7;
  color: var(--text-2);
}

li[data-action='APPROVE'] .tl-icon {
  background: var(--ok-soft);
  color: var(--ok);
}

li[data-action='REJECT'] .tl-icon {
  background: var(--danger-soft);
  color: var(--danger);
}

li[data-action='SUBMIT'] .tl-icon {
  background: var(--info-soft);
  color: var(--info);
}

li[data-action='ENTRY_EDIT_AFTER_SUBMIT'] .tl-icon {
  background: var(--warn-soft);
  color: var(--warn);
}

.tl-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 4px;
  font-size: 0.875rem;
}

.tl-detail {
  color: var(--text-2);
}

.tl-time {
  font-size: 0.78rem;
  color: var(--muted);
}

@media (max-width: 760px) {
  .totals {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
