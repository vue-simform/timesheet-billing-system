<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import EntryDialog, { type DialogTarget } from '@/components/EntryDialog.vue';
import { useAuthStore } from '@/stores/auth';
import { useProjectsStore } from '@/stores/projects';
import { useTimesheetStore } from '@/stores/timesheet';
import type { Entry } from '@/types/entries';
import { STATUS_LABELS } from '@/types/submissions';
import { apiErrorMessage } from '@/utils/apiError';
import { addDays, formatDateTime, formatDay, formatHours as fmt, formatWeek, isValidDate, mondayOf, todayIn } from '@/utils/dates';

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
const weekTotal = computed(() => dayTotals.value.reduce((a, b) => a + b, 0));
const billableTotal = computed(() => timesheet.entries.filter((e) => e.billable).reduce((sum, e) => sum + e.hours, 0));

const addableRows = computed(() =>
  projects.projects.map((p) => ({
    project: p,
    tasks: p.tasks.filter((t) => !rows.value.some((r) => r.key === rowKey(p.id, t.id))),
  })),
);

function label(r: Row) {
  return `${projects.project(r.projectId)?.name ?? '…'} ${projects.task(r.projectId, r.taskId)?.name ?? ''}`;
}

function rowTotal(r: Row) {
  return [...(cells.value.get(r.key)?.values() ?? [])].reduce((sum, e) => sum + e.hours, 0);
}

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
  if (timesheet.readOnly) return;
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
  <section class="card">
    <header class="sheet-header">
      <div>
        <h1>
          My timesheet
          <span v-if="timesheet.submission" class="status-badge" :data-status="timesheet.status">
            {{ STATUS_LABELS[timesheet.status] }}
          </span>
        </h1>
        <p class="muted">Week of {{ formatWeek(weekStart) }}</p>
      </div>
      <nav class="week-nav" aria-label="Week navigation">
        <button type="button" aria-label="Previous week" @click="goToWeek(addDays(weekStart, -7))">‹ Prev</button>
        <button type="button" :disabled="weekStart === mondayOf(today)" @click="goToWeek(mondayOf(today))">This week</button>
        <button type="button" aria-label="Next week" @click="goToWeek(addDays(weekStart, 7))">Next ›</button>
      </nav>
    </header>

    <template v-if="timesheet.submission && !timesheet.loading">
      <div v-if="timesheet.status === 'REJECTED'" class="banner rejected" role="status">
        <strong>Sent back by {{ timesheet.submission.decidedBy?.name ?? 'your manager' }}:</strong>
        <span class="reason">“{{ timesheet.submission.reason }}”</span>
        <span>Fix your entries and submit again.</span>
      </div>
      <div v-else-if="timesheet.status === 'SUBMITTED'" class="banner info" role="status">
        Submitted<template v-if="timesheet.submission.submittedAt">
          {{ formatDateTime(timesheet.submission.submittedAt, userTz) }}</template
        >, waiting for approval. Changing an entry moves the week back to draft.
      </div>
      <div v-else-if="timesheet.status === 'APPROVED'" class="banner approved" role="status">
        Approved by {{ timesheet.submission.decidedBy?.name ?? 'your manager'
        }}<template v-if="timesheet.submission.decidedAt"> on {{ formatDateTime(timesheet.submission.decidedAt, userTz) }}</template>.
        This week is read-only; ask your manager to reopen it if something needs to change.
      </div>
    </template>
    <div v-if="timesheet.notice" class="banner info" role="status">
      <span>{{ timesheet.notice }}</span>
      <button type="button" class="link" @click="timesheet.notice = null">Dismiss</button>
    </div>

    <div v-if="timesheet.warnings.length" class="banner warn" role="status">
      <strong>Check your hours:</strong>
      <ul>
        <li v-for="w in timesheet.warnings" :key="w.code + w.date">{{ w.message }}</li>
      </ul>
      <button type="button" class="link" @click="timesheet.warnings = []">Dismiss</button>
    </div>
    <p v-if="timesheet.error" class="form-error" role="alert">{{ timesheet.error }}</p>
    <p v-if="projectsError" class="form-error" role="alert">{{ projectsError }}</p>

    <div class="grid-wrap" :aria-busy="timesheet.loading">
      <table class="grid">
        <thead>
          <tr>
            <th scope="col" class="task-col">Project / task</th>
            <th v-for="d in timesheet.days" :key="d" scope="col" :class="{ today: d === today }">{{ formatDay(d) }}</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.key">
            <th scope="row" class="task-col">
              <span class="project-name">{{ projects.project(r.projectId)?.name ?? 'Unknown project' }}</span>
              <span class="task-name">{{ projects.task(r.projectId, r.taskId)?.name }}</span>
            </th>
            <td v-for="d in timesheet.days" :key="d" :class="{ today: d === today }">
              <button
                type="button"
                class="cell"
                :class="{ filled: cells.get(r.key)?.has(d), nonbillable: cells.get(r.key)?.get(d)?.billable === false }"
                :aria-label="`${label(r)} on ${formatDay(d)}`"
                :disabled="timesheet.readOnly"
                @click="openCell(r, d)"
              >
                {{ cells.get(r.key)?.has(d) ? fmt(cells.get(r.key)!.get(d)!.hours) : timesheet.readOnly ? '' : '+' }}
              </button>
            </td>
            <td class="total">{{ fmt(rowTotal(r)) }}</td>
          </tr>
          <tr v-if="rows.length === 0 && !timesheet.loading">
            <td :colspan="9" class="empty">No time logged this week. Add a row below to start.</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" class="task-col">Day total</th>
            <td v-for="(t, i) in dayTotals" :key="i" :class="{ over: t > 12 }">{{ fmt(t) }}</td>
            <td class="total">{{ fmt(weekTotal) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>

    <footer class="sheet-footer">
      <form v-if="!timesheet.readOnly" class="add-row" @submit.prevent="addRow">
        <label class="sr-only" for="add-row">Add a project and task row</label>
        <select id="add-row" v-model="newRow">
          <option value="" disabled>Add a row…</option>
          <optgroup v-for="g in addableRows" :key="g.project.id" :label="g.project.name">
            <option v-for="t in g.tasks" :key="t.id" :value="`${g.project.id}:${t.id}`">{{ t.name }}</option>
          </optgroup>
        </select>
        <button type="submit" :disabled="!newRow">Add</button>
      </form>
      <div class="submit-area">
        <p class="muted">{{ fmt(weekTotal) }} h this week · {{ fmt(billableTotal) }} h billable</p>
        <button
          v-if="timesheet.status === 'DRAFT' || timesheet.status === 'REJECTED'"
          type="button"
          class="primary"
          :disabled="!timesheet.canSubmit"
          :title="timesheet.entries.length === 0 ? 'Log some hours before submitting' : undefined"
          @click="onSubmitWeek"
        >
          {{ timesheet.submitting ? 'Submitting…' : timesheet.status === 'REJECTED' ? 'Resubmit week' : 'Submit week' }}
        </button>
      </div>
    </footer>
    <p v-if="submitError" class="form-error submit-error" role="alert">{{ submitError }}</p>
  </section>

  <EntryDialog :target="dialogTarget" @close="dialogTarget = null" />
</template>

<style scoped>
.sheet-header {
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
.sheet-header .muted {
  margin: 4px 0 0;
}
.week-nav {
  display: flex;
  gap: 6px;
}
.banner {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: baseline;
  padding: 10px 12px;
  border-radius: 6px;
  margin-bottom: 12px;
}
.banner ul {
  margin: 0;
  padding-left: 18px;
  flex: 1;
}
.warn {
  background: #fef3c7;
  color: #92400e;
}
.info {
  background: #eff6ff;
  color: #1e40af;
}
.approved {
  background: #dcfce7;
  color: #166534;
}
.rejected {
  background: #fee2e2;
  color: #991b1b;
}
.reason {
  font-style: italic;
}
h1 {
  display: flex;
  align-items: center;
  gap: 10px;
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
.submit-area {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-left: auto;
}
.submit-area p {
  margin: 0;
}
.submit-error {
  margin-top: 12px;
}
.cell:disabled {
  cursor: default;
  opacity: 1;
}
button.link {
  border: none;
  background: none;
  text-decoration: underline;
  color: inherit;
  padding: 0;
}
.form-error {
  margin-bottom: 12px;
}
.grid-wrap {
  overflow-x: auto;
}
.grid-wrap[aria-busy='true'] {
  opacity: 0.6;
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
.task-col {
  text-align: left !important;
  min-width: 200px;
}
.project-name {
  display: block;
  font-weight: 600;
}
.task-name {
  color: var(--muted);
  font-weight: 400;
}
.today {
  background: #eff6ff;
}
.cell {
  width: 100%;
  min-width: 52px;
  border: 1px dashed var(--border);
  color: var(--muted);
}
.cell.filled {
  border-style: solid;
  color: var(--text);
  font-weight: 600;
}
.cell.nonbillable {
  background: #f3f4f6;
  font-style: italic;
}
.total {
  font-weight: 600;
}
.over {
  color: #b45309;
  font-weight: 700;
}
.empty {
  color: var(--muted);
  padding: 24px !important;
}
tfoot th,
tfoot td {
  font-weight: 600;
  border-bottom: none;
}
.sheet-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 16px;
}
.add-row {
  display: flex;
  gap: 8px;
}
.add-row select {
  min-width: 220px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
