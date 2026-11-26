<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from '@/components/AppIcon.vue';
import EntryDialog, { type DialogTarget } from '@/components/EntryDialog.vue';
import StatusBadge from '@/components/StatusBadge.vue';
import { useAuthStore } from '@/stores/auth';
import { useProjectsStore } from '@/stores/projects';
import { useTimesheetStore } from '@/stores/timesheet';
import type { Entry } from '@/types/entries';
import { apiErrorMessage } from '@/utils/apiError';
import {
  addDays,
  formatDateTime,
  formatDay,
  formatDayMonth,
  formatHours as fmt,
  formatMonth,
  formatWeek,
  formatWeekday,
  isValidDate,
  isWeekend,
  mondayOf,
  todayIn,
} from '@/utils/dates';
import { colorFor } from '@/utils/identity';

// Same threshold the server warns at (DAY_WARN_HOURS); here it only colours the day total.
const DAY_WARN_HOURS = 12;

interface Row {
  key: string;
  projectId: string;
  taskId: string;
}

const auth = useAuthStore();
const projects = useProjectsStore();
const timesheet = useTimesheetStore();
const route = useRoute();
const router = useRouter();

const userTz = computed(() => auth.user?.timezone ?? 'UTC');
const today = computed(() => todayIn(userTz.value));
const projectsError = ref<string | null>(null);
const submitError = ref<string | null>(null);
const extraRows = ref<Row[]>([]);
const newRow = ref('');
const dialogTarget = ref<DialogTarget | null>(null);

const rowKey = (projectId: string, taskId: string) => `${projectId}:${taskId}`;

// The visible week lives in the URL (?week=YYYY-MM-DD), so refresh and back/forward keep it.
const weekStart = computed(() => {
  const q = route.query.week;
  return typeof q === 'string' && isValidDate(q) ? mondayOf(q) : mondayOf(today.value);
});
const isCurrentWeek = computed(() => weekStart.value === mondayOf(today.value));

// Cell lookup: "projectId:taskId" -> date -> entry (built once per change, not per cell render).
const cells = computed(() => {
  const map = new Map<string, Map<string, Entry>>();
  for (const e of timesheet.entries) {
    const key = rowKey(e.projectId, e.taskId);
    if (!map.has(key)) map.set(key, new Map());
    map.get(key)!.set(e.workDate, e);
  }
  return map;
});

const rows = computed<Row[]>(() => {
  const seen = new Map<string, Row>();
  for (const e of timesheet.entries) {
    const key = rowKey(e.projectId, e.taskId);
    if (!seen.has(key)) seen.set(key, { key, projectId: e.projectId, taskId: e.taskId });
  }
  for (const r of extraRows.value) if (!seen.has(r.key)) seen.set(r.key, r);
  return [...seen.values()].sort((a, b) => label(a).localeCompare(label(b)));
});

const dayTotals = computed(() =>
  timesheet.days.map((d) => timesheet.entries.filter((e) => e.workDate === d).reduce((sum, e) => sum + e.hours, 0)),
);

// Week summary shown above the grid.
const summary = computed(() => {
  const total = dayTotals.value.reduce((a, b) => a + b, 0);
  const billable = timesheet.entries.filter((e) => e.billable).reduce((sum, e) => sum + e.hours, 0);
  return {
    total,
    billable,
    nonBillable: total - billable,
    billablePct: total > 0 ? Math.round((billable / total) * 100) : 0,
    daysLogged: dayTotals.value.filter((t) => t > 0).length,
  };
});

const addableRows = computed(() =>
  projects.projects
    .map((p) => ({
      project: p,
      tasks: p.tasks.filter((t) => !rows.value.some((r) => r.key === rowKey(p.id, t.id))),
    }))
    .filter((g) => g.tasks.length > 0),
);

function label(r: Row) {
  return `${projects.project(r.projectId)?.name ?? '…'} ${projects.task(r.projectId, r.taskId)?.name ?? ''}`;
}

function rowTotal(r: Row) {
  return [...(cells.value.get(r.key)?.values() ?? [])].reduce((sum, e) => sum + e.hours, 0);
}

function cellLabel(r: Row, date: string, entry: Entry | undefined) {
  const base = `${label(r)}, ${formatDay(date)}`;
  const parts = [entry ? `${base}: ${fmt(entry.hours)} hours` : `${base}: no time logged`];
  if (entry && !entry.billable) parts.push('non-billable');
  if (entry?.note) parts.push('note: ' + entry.note);
  if (timesheet.isLocked(date)) parts.push('locked');
  return parts.join(', ');
}

// Locked months that appear in the visible week, for the banner ("October 2026").
const lockedMonthLabels = computed(() =>
  [...new Set(timesheet.lockedDays.map((d) => d.slice(0, 7)))].map((m) => formatMonth(m)),
);

const cellDisabled = (date: string) => timesheet.readOnly || timesheet.isLocked(date);

async function onSubmitWeek() {
  submitError.value = null;
  try {
    await timesheet.submitWeek();
  } catch (err) {
    submitError.value = apiErrorMessage(err);
  }
}

function goToWeek(monday: string) {
  void router.replace({ query: { ...route.query, week: monday } });
}

function openCell(r: Row, date: string) {
  if (cellDisabled(date)) return;
  const entry = cells.value.get(r.key)?.get(date) ?? null;
  dialogTarget.value = { entry, projectId: r.projectId, taskId: r.taskId, workDate: date };
}

function addRow() {
  if (!newRow.value) return;
  const [projectId, taskId] = newRow.value.split(':');
  extraRows.value.push({ key: newRow.value, projectId, taskId });
  newRow.value = '';
}

watch(weekStart, (monday) => {
  extraRows.value = [];
  submitError.value = null;
  void timesheet.loadWeek(monday);
});

onMounted(async () => {
  void timesheet.loadWeek(weekStart.value);
  try {
    await projects.ensureLoaded();
  } catch (err) {
    projectsError.value = apiErrorMessage(err);
  }
});
</script>

<template>
  <header class="page-header">
    <div>
      <h1>
        My timesheet
        <StatusBadge v-if="timesheet.submission" :status="timesheet.status" />
      </h1>
      <p>Log your hours for each project and task. Submit the week when it's complete.</p>
    </div>
    <nav class="week-nav" aria-label="Week navigation">
      <button type="button" class="icon-only" title="Previous week" @click="goToWeek(addDays(weekStart, -7))">
        <AppIcon name="chevron-left" />
        <span class="sr-only">Previous week</span>
      </button>
      <span class="week-label num"><AppIcon name="calendar" :size="16" /> {{ formatWeek(weekStart) }}</span>
      <button type="button" class="icon-only" title="Next week" @click="goToWeek(addDays(weekStart, 7))">
        <AppIcon name="chevron-right" />
        <span class="sr-only">Next week</span>
      </button>
      <button type="button" :disabled="isCurrentWeek" @click="goToWeek(mondayOf(today))">This week</button>
    </nav>
  </header>

  <section class="stats" aria-label="Week summary">
    <div class="stat card">
      <span class="stat-label">Total this week</span>
      <span class="stat-value num">{{ fmt(summary.total) }} <small>h</small></span>
      <span class="stat-sub">{{ summary.daysLogged }} of 7 days logged</span>
    </div>
    <div class="stat card">
      <span class="stat-label">Billable</span>
      <span class="stat-value num">{{ fmt(summary.billable) }} <small>h</small></span>
      <span class="meter" aria-hidden="true"><span :style="{ width: `${summary.billablePct}%` }" /></span>
      <span class="stat-sub">{{ summary.billablePct }}% of logged time</span>
    </div>
    <div class="stat card">
      <span class="stat-label">Non-billable</span>
      <span class="stat-value num">{{ fmt(summary.nonBillable) }} <small>h</small></span>
      <span class="stat-sub">Internal work, meetings, support</span>
    </div>
    <div class="stat card">
      <span class="stat-label">Week status</span>
      <span class="stat-value status-value">
        <StatusBadge :status="timesheet.status" />
      </span>
      <span class="stat-sub">
        <template v-if="timesheet.status === 'SUBMITTED' && timesheet.submission?.submittedAt">
          Sent {{ formatDateTime(timesheet.submission.submittedAt, userTz) }}
        </template>
        <template v-else-if="timesheet.status === 'APPROVED' && timesheet.submission?.decidedAt">
          {{ formatDateTime(timesheet.submission.decidedAt, userTz) }}
        </template>
        <template v-else-if="timesheet.status === 'REJECTED'">Needs changes</template>
        <template v-else>Not submitted yet</template>
      </span>
    </div>
  </section>

  <template v-if="timesheet.submission && !timesheet.loading">
    <div v-if="timesheet.status === 'REJECTED'" class="banner danger" role="status">
      <AppIcon name="undo" />
      <div class="banner-body">
        <strong>{{ timesheet.submission.decidedBy?.name ?? 'Your manager' }} sent this week back</strong>
        <p>“{{ timesheet.submission.reason }}”</p>
        <p v-if="!lockedMonthLabels.length">Fix the entries, then resubmit.</p>
        <p v-else-if="timesheet.allLocked">
          This week is in {{ lockedMonthLabels.join(' and ') }}, which is locked for invoicing, so its hours can't be changed.
          Ask Finance to unlock the month if they need correcting, or resubmit the week as it is.
        </p>
        <p v-else>
          Days in {{ lockedMonthLabels.join(' and ') }} are locked for invoicing. Fix the other days, then resubmit. Ask
          Finance to unlock the month if a locked day needs correcting.
        </p>
      </div>
    </div>
    <div v-else-if="timesheet.status === 'SUBMITTED'" class="banner info" role="status">
      <AppIcon name="send" />
      <div class="banner-body">
        <strong>Waiting for approval</strong>
        <p>You can still make changes, but any change moves the week back to draft and you'll need to submit again.</p>
      </div>
    </div>
    <div v-else-if="timesheet.status === 'APPROVED'" class="banner ok" role="status">
      <AppIcon name="check-circle" />
      <div class="banner-body">
        <strong>Approved by {{ timesheet.submission.decidedBy?.name ?? 'your manager' }}</strong>
        <p>This week is read-only. If something is wrong, ask your manager to reopen it.</p>
      </div>
    </div>
  </template>

  <!-- A rejected week explains the lock in its own banner above. -->
  <div
    v-if="lockedMonthLabels.length && !timesheet.loading && timesheet.status !== 'REJECTED'"
    class="banner locked"
    role="status"
  >
    <AppIcon name="lock" />
    <div class="banner-body">
      <strong>{{ lockedMonthLabels.join(' and ') }} {{ lockedMonthLabels.length > 1 ? 'are' : 'is' }} locked for invoicing</strong>
      <p>
        Days marked <em>Locked</em> are read-only. Ask Finance if something in a locked month needs correcting.
        <template v-if="!timesheet.allLocked">You can still change the other days of this week.</template>
      </p>
    </div>
  </div>

  <div v-if="timesheet.notice" class="banner info" role="status">
    <AppIcon name="info" />
    <div class="banner-body">{{ timesheet.notice }}</div>
    <button type="button" class="link" @click="timesheet.notice = null">Dismiss</button>
  </div>

  <div v-if="timesheet.warnings.length" class="banner warn" role="status">
    <AppIcon name="alert" />
    <div class="banner-body">
      <strong>These hours look high</strong>
      <ul>
        <li v-for="w in timesheet.warnings" :key="w.code + w.date">{{ w.message }}</li>
      </ul>
    </div>
    <button type="button" class="link" @click="timesheet.warnings = []">Dismiss</button>
  </div>

  <p v-if="timesheet.error" class="form-error spaced" role="alert">{{ timesheet.error }}</p>
  <p v-if="projectsError" class="form-error spaced" role="alert">{{ projectsError }}</p>

  <section class="card sheet">
    <div class="table-wrap" :aria-busy="timesheet.loading">
      <table class="grid">
        <thead>
          <tr>
            <th scope="col" class="task-col">Project / task</th>
            <th
              v-for="d in timesheet.days"
              :key="d"
              scope="col"
              class="day-col"
              :class="{ today: d === today, weekend: isWeekend(d), locked: timesheet.isLocked(d) }"
            >
              <span class="dow">{{ formatWeekday(d) }}</span>
              <span class="dom">{{ formatDayMonth(d) }}</span>
              <span v-if="timesheet.isLocked(d)" class="badge lock-badge" data-status="LOCKED">Locked</span>
            </th>
            <th scope="col" class="total-col">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.key">
            <th scope="row" class="task-col">
              <span class="task-cell">
                <span class="project-dot" :style="{ background: colorFor(r.projectId) }" aria-hidden="true" />
                <span class="task-text">
                  <span class="project-name">{{ projects.project(r.projectId)?.name ?? 'Unknown project' }}</span>
                  <span class="task-name">{{ projects.task(r.projectId, r.taskId)?.name }}</span>
                </span>
              </span>
            </th>
            <td
              v-for="d in timesheet.days"
              :key="d"
              :class="{ today: d === today, weekend: isWeekend(d), locked: timesheet.isLocked(d) }"
            >
              <button
                type="button"
                class="cell num"
                :class="{
                  filled: cells.get(r.key)?.has(d),
                  nonbillable: cells.get(r.key)?.get(d)?.billable === false,
                }"
                :aria-label="cellLabel(r, d, cells.get(r.key)?.get(d))"
                :title="timesheet.isLocked(d) ? 'Locked for invoicing' : (cells.get(r.key)?.get(d)?.note ?? undefined)"
                :disabled="cellDisabled(d)"
                @click="openCell(r, d)"
              >
                <template v-if="cells.get(r.key)?.has(d)">{{ fmt(cells.get(r.key)!.get(d)!.hours) }}</template>
                <AppIcon v-else-if="!cellDisabled(d)" name="plus" :size="14" class="add-icon" />
                <span v-if="cells.get(r.key)?.get(d)?.note" class="note-dot" aria-hidden="true" />
              </button>
            </td>
            <td class="total-col num">{{ fmt(rowTotal(r)) }}</td>
          </tr>
          <tr v-if="rows.length === 0 && !timesheet.loading">
            <td :colspan="9" class="empty-state">
              <strong>No time logged this week</strong>
              Pick a project and task below to add your first row.
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" class="task-col">Day total</th>
            <td
              v-for="(t, i) in dayTotals"
              :key="i"
              class="num"
              :class="{
                over: t > DAY_WARN_HOURS,
                today: timesheet.days[i] === today,
                weekend: isWeekend(timesheet.days[i]),
                locked: timesheet.isLocked(timesheet.days[i]),
              }"
              :title="t > DAY_WARN_HOURS ? `More than ${DAY_WARN_HOURS} h on this day` : undefined"
            >
              {{ t > 0 ? fmt(t) : '–' }}
            </td>
            <td class="total-col num">{{ fmt(summary.total) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <footer class="sheet-footer">
      <form v-if="!timesheet.readOnly && !timesheet.allLocked" class="add-row" @submit.prevent="addRow">
        <label class="sr-only" for="add-row">Add a project and task row</label>
        <select id="add-row" v-model="newRow">
          <option value="" disabled>Add a project / task…</option>
          <optgroup v-for="g in addableRows" :key="g.project.id" :label="g.project.name">
            <option v-for="t in g.tasks" :key="t.id" :value="`${g.project.id}:${t.id}`">{{ t.name }}</option>
          </optgroup>
        </select>
        <button type="submit" :disabled="!newRow"><AppIcon name="plus" :size="16" /> Add row</button>
      </form>

      <div class="legend muted">
        <span><span class="swatch nb" aria-hidden="true" /> Non-billable</span>
        <span><span class="note-dot static" aria-hidden="true" /> Has a note</span>
        <span v-if="timesheet.lockedDays.length"><span class="swatch lk" aria-hidden="true" /> Locked</span>
      </div>

      <button
        v-if="timesheet.status === 'DRAFT' || timesheet.status === 'REJECTED'"
        type="button"
        class="primary submit"
        :disabled="!timesheet.canSubmit"
        :title="timesheet.entries.length === 0 ? 'Log some hours before submitting' : undefined"
        @click="onSubmitWeek"
      >
        <AppIcon name="send" :size="16" />
        {{ timesheet.submitting ? 'Submitting…' : timesheet.status === 'REJECTED' ? 'Resubmit week' : 'Submit week' }}
      </button>
    </footer>
    <p v-if="submitError" class="form-error submit-error" role="alert">{{ submitError }}</p>
  </section>

  <EntryDialog :target="dialogTarget" @close="dialogTarget = null" />
</template>

<style scoped>
.week-nav {
  display: flex;
  align-items: center;
  gap: 6px;
}

.week-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 210px;
  justify-content: center;
  padding: 7px 12px;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--text-2);
}

.week-label svg {
  color: var(--muted);
}

/* ---- Summary cards ---- */

.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 20px;
}

.stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 16px 18px;
}

.stat-label {
  font-size: 0.8rem;
  font-weight: 500;
  color: var(--muted);
}

.stat-value {
  font-size: 1.6rem;
  font-weight: 650;
  line-height: 1.2;
}

.stat-value small {
  font-size: 0.9rem;
  font-weight: 500;
  color: var(--muted);
}

.status-value {
  display: flex;
  align-items: center;
  min-height: 2rem;
}

.stat-sub {
  font-size: 0.78rem;
  color: var(--muted);
}

.meter {
  display: block;
  height: 4px;
  border-radius: 2px;
  background: #eaecf0;
  overflow: hidden;
  margin: 4px 0 2px;
}

.meter span {
  display: block;
  height: 100%;
  background: var(--ok);
}

.spaced {
  margin-bottom: 16px;
}

/* ---- Grid ---- */

.sheet {
  overflow: hidden;
}

.grid {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.875rem;
}

.grid th,
.grid td {
  border-bottom: 1px solid var(--border);
  padding: 8px 6px;
  text-align: center;
  white-space: nowrap;
}

.grid thead th {
  background: var(--surface-2);
  padding: 10px 6px;
  font-weight: 600;
  color: var(--muted);
}

.grid .task-col {
  text-align: left;
  min-width: 230px;
  padding-left: 20px;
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
  min-width: 0;
}

.project-name {
  font-weight: 600;
  color: var(--text);
}

.task-name {
  font-weight: 400;
  font-size: 0.8rem;
  color: var(--muted);
}

.day-col {
  min-width: 72px;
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
  font-weight: 600;
}

.weekend {
  background: #fafafb;
}

.grid thead th.weekend {
  background: #f2f3f5;
}

.grid .today,
.grid thead th.today {
  background: var(--accent-soft);
}

.grid thead th.today {
  box-shadow: inset 0 3px 0 var(--accent);
}

thead .today .dom,
thead .today .dow {
  color: var(--accent);
}

.cell {
  position: relative;
  width: 100%;
  min-width: 56px;
  height: 36px;
  padding: 0;
  border: 1px dashed transparent;
  background: transparent;
  box-shadow: none;
  color: var(--muted);
  font-weight: 600;
}

tr:hover .cell:not(.filled):not(:disabled) {
  border-color: var(--border-strong);
}

.grid tr .cell:hover:not(:disabled),
.grid tr:hover .cell:hover:not(.filled):not(:disabled) {
  background: var(--surface);
  border-color: var(--accent);
}

.add-icon {
  opacity: 0;
}

tr:hover .add-icon,
.cell:focus-visible .add-icon {
  opacity: 0.7;
}

.cell.filled {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
}

.cell.nonbillable {
  background: repeating-linear-gradient(-45deg, #f6f7f9, #f6f7f9 4px, #eceef2 4px, #eceef2 8px);
  color: var(--text-2);
}

.cell:disabled {
  cursor: default;
  opacity: 1;
}

.note-dot {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warn);
}

.note-dot.static {
  position: static;
  display: inline-block;
}

.grid .total-col {
  font-weight: 650;
  color: var(--text);
  padding-right: 20px;
  min-width: 64px;
}

.grid td.empty-state {
  padding: 40px 16px;
  white-space: normal;
}

.grid tfoot th,
.grid tfoot td {
  background: var(--surface-2);
  font-weight: 650;
  color: var(--text-2);
  border-bottom: none;
}

.grid tfoot td.over {
  color: var(--warn);
  background: var(--warn-soft);
}

/* ---- Footer ---- */

.sheet-footer {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  padding: 14px 20px;
  border-top: 1px solid var(--border);
}

.add-row {
  display: flex;
  gap: 8px;
}

.add-row select {
  min-width: 240px;
}

.legend {
  display: flex;
  gap: 16px;
  font-size: 0.78rem;
}

.legend > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.swatch.nb {
  display: inline-block;
  width: 14px;
  height: 10px;
  border-radius: 2px;
  background: repeating-linear-gradient(-45deg, #f6f7f9, #f6f7f9 3px, #d9dce3 3px, #d9dce3 6px);
}

.swatch.lk {
  display: inline-block;
  width: 14px;
  height: 10px;
  border-radius: 2px;
  background: var(--locked-soft);
  border: 1px solid var(--border-strong);
}

/* Locked days: greyed and read-only (the server and DB refuse writes anyway). */
.grid .locked,
.grid thead th.locked {
  background: var(--locked-soft);
}

.grid td.locked .cell {
  color: var(--muted);
}

.grid td.locked .cell.filled {
  background: transparent;
  border-style: dashed;
}

.lock-badge {
  margin-top: 4px;
  padding: 0 7px;
  font-size: 0.68rem;
}

.submit {
  margin-left: auto;
}

.submit-error {
  margin: 0 20px 16px;
}

@media (max-width: 960px) {
  .stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 520px) {
  .stats {
    grid-template-columns: 1fr;
  }

  .week-label {
    min-width: 0;
  }
}
</style>
