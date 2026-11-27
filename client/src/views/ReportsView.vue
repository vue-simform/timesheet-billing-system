<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from '@/components/AppIcon.vue';
import { useAuthStore } from '@/stores/auth';
import { useReportsStore } from '@/stores/reports';
import type { RollupDimension, RollupRow } from '@/types/reports';
import { addMonths, formatHours as fmt, formatMonth, monthSpan, todayIn } from '@/utils/dates';

const MAX_MONTHS = 36; // same bound as the server
const DEBOUNCE_MS = 300;

const GROUPINGS: { value: string; label: string; dims: RollupDimension[] }[] = [
  { value: 'project', label: 'Project', dims: ['project'] },
  { value: 'person', label: 'Person', dims: ['person'] },
  { value: 'month', label: 'Month', dims: ['month'] },
  { value: 'project,month', label: 'Project × month', dims: ['project', 'month'] },
  { value: 'person,month', label: 'Person × month', dims: ['person', 'month'] },
  { value: 'person,project', label: 'Person × project', dims: ['person', 'project'] },
];

const DIM_LABELS: Record<RollupDimension, string> = { person: 'Person', project: 'Project', month: 'Month' };

const auth = useAuthStore();
const reports = useReportsStore();

const thisMonth = computed(() => todayIn(auth.user?.timezone ?? 'UTC').slice(0, 7));
const scopeNote = computed(() =>
  auth.user?.role === 'FINANCE' ? 'All projects.' : 'Projects you manage, with every contributor’s hours on them.',
);

// ---------- Rollup filters (debounced) ----------
const grouping = ref('project');
const from = ref(addMonths(thisMonth.value, -11));
const to = ref(thisMonth.value);

const rangeError = computed(() => {
  if (!from.value || !to.value) return 'Pick both months';
  if (from.value > to.value) return '“To” must be on or after “From”';
  if (monthSpan(from.value, to.value) > MAX_MONTHS) return `Pick at most ${MAX_MONTHS} months`;
  return null;
});

let debounce: ReturnType<typeof setTimeout> | undefined;

function scheduleRollup() {
  clearTimeout(debounce);
  if (rangeError.value) return;
  const dims = GROUPINGS.find((g) => g.value === grouping.value)?.dims ?? ['project'];
  const query = { groupBy: dims, from: from.value, to: to.value };
  debounce = setTimeout(() => void reports.loadRollup(query), DEBOUNCE_MS);
}

watch([grouping, from, to], scheduleRollup);

// Columns follow the grouping the server actually returned, so a pending request can't mislabel the rows.
const columns = computed<RollupDimension[]>(() => reports.rollup?.groupBy ?? []);

function cell(row: RollupRow, dim: RollupDimension): string {
  if (dim === 'person') return row.userName ?? '';
  if (dim === 'project') return row.projectName ?? '';
  return row.month ? formatMonth(row.month) : '';
}

const rowKey = (row: RollupRow) => [row.userId, row.projectId, row.month].filter(Boolean).join('|');

// ---------- Budget report ----------
const asOf = ref(''); // '' = all time

watch(asOf, (value) => void reports.loadBudget(value || null));

const overBudgetCount = computed(() => reports.budget?.projects.filter((p) => p.overBudget).length ?? 0);

function barWidth(percent: number | null): string {
  return `${Math.min(percent ?? 0, 100)}%`;
}

onMounted(() => {
  void reports.loadBudget(null);
  scheduleRollup();
});

onBeforeUnmount(() => clearTimeout(debounce));
</script>

<template>
  <header class="page-header">
    <div>
      <h1>Reports</h1>
      <p>Hours by person, project and month, and each project’s hours against its budget. {{ scopeNote }}</p>
    </div>
  </header>

  <!-- Budget report -->
  <section class="card">
    <div class="card-head">
      <div>
        <h2>Budget</h2>
        <span class="muted">
          {{ reports.budget?.asOf ? `Hours logged up to the end of ${formatMonth(reports.budget.asOf)}` : 'All hours logged so far' }}
        </span>
      </div>
      <div class="filters">
        <label class="field inline">
          <span>As of</span>
          <input v-model="asOf" type="month" :max="thisMonth" />
        </label>
        <button v-if="asOf" type="button" class="ghost" @click="asOf = ''">All time</button>
      </div>
    </div>

    <p v-if="reports.budgetError" class="form-error spaced-in" role="alert">{{ reports.budgetError }}</p>

    <div v-if="overBudgetCount > 0" class="banner danger spaced-in" role="status">
      <AppIcon name="alert" />
      <div class="banner-body">
        <strong>{{ overBudgetCount }} project{{ overBudgetCount === 1 ? ' is' : 's are' }} over budget</strong>
      </div>
    </div>

    <div class="table-wrap" :aria-busy="reports.budgetLoading">
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col">Manager</th>
            <th scope="col" class="num">Budget</th>
            <th scope="col" class="num">Logged</th>
            <th scope="col" class="num">Billable</th>
            <th scope="col" class="num">Non-billable</th>
            <th scope="col" class="num">Remaining</th>
            <th scope="col" class="usage-col">Used</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in reports.budget?.projects ?? []" :key="p.projectId" :class="{ over: p.overBudget }">
            <th scope="row" class="name-col">
              {{ p.projectName }}
              <span class="muted tz">{{ p.timezone }}</span>
            </th>
            <td>{{ p.managerName }}</td>
            <td class="num">{{ fmt(p.budgetHours) }} h</td>
            <td class="num">{{ fmt(p.loggedHours) }} h</td>
            <td class="num">{{ fmt(p.billableHours) }} h</td>
            <td class="num">{{ fmt(p.nonBillableHours) }} h</td>
            <td class="num remaining">{{ fmt(p.remainingHours) }} h</td>
            <td class="usage-col">
              <div class="usage">
                <div class="bar" role="presentation">
                  <div class="bar-fill" :style="{ width: barWidth(p.percentUsed) }" />
                </div>
                <span class="num pct">{{ p.percentUsed === null ? '–' : `${p.percentUsed}%` }}</span>
                <span v-if="p.overBudget" class="badge" data-status="REJECTED">Over</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="reports.budget && reports.budget.projects.length === 0" class="empty-state">
        <strong>No projects</strong>
        You don’t manage any projects yet.
      </div>
    </div>
    <p v-if="reports.budget?.truncated" class="muted spaced-in">Showing the first {{ reports.budget.projects.length }} projects.</p>
  </section>

  <!-- Rollup -->
  <section class="card rollup">
    <div class="card-head">
      <h2>Totals</h2>
      <div class="filters">
        <label class="field inline">
          <span>Group by</span>
          <select v-model="grouping">
            <option v-for="g in GROUPINGS" :key="g.value" :value="g.value">{{ g.label }}</option>
          </select>
        </label>
        <label class="field inline">
          <span>From</span>
          <input v-model="from" type="month" />
        </label>
        <label class="field inline">
          <span>To</span>
          <input v-model="to" type="month" />
        </label>
      </div>
    </div>

    <p v-if="rangeError" class="field-error spaced-in" role="alert">{{ rangeError }}</p>
    <p v-else-if="reports.rollupError" class="form-error spaced-in" role="alert">{{ reports.rollupError }}</p>

    <div class="table-wrap" :aria-busy="reports.rollupLoading">
      <table v-if="reports.rollup" class="data-table">
        <thead>
          <tr>
            <th v-for="dim in columns" :key="dim" scope="col">{{ DIM_LABELS[dim] }}</th>
            <th scope="col" class="num">Total</th>
            <th scope="col" class="num">Billable</th>
            <th scope="col" class="num">Non-billable</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in reports.rollup.rows" :key="rowKey(row)">
            <td v-for="dim in columns" :key="dim">{{ cell(row, dim) }}</td>
            <td class="num">{{ fmt(row.totalHours) }} h</td>
            <td class="num">{{ fmt(row.billableHours) }} h</td>
            <td class="num">{{ fmt(row.nonBillableHours) }} h</td>
          </tr>
        </tbody>
        <tfoot v-if="reports.rollup.rows.length > 0">
          <tr>
            <th scope="row" :colspan="columns.length">Total</th>
            <td class="num">{{ fmt(reports.rollup.totals.totalHours) }} h</td>
            <td class="num">{{ fmt(reports.rollup.totals.billableHours) }} h</td>
            <td class="num">{{ fmt(reports.rollup.totals.nonBillableHours) }} h</td>
          </tr>
        </tfoot>
      </table>
      <div v-if="reports.rollup && reports.rollup.rows.length === 0" class="empty-state">
        <strong>No hours in this range</strong>
        Try a wider range of months.
      </div>
    </div>
    <p v-if="reports.rollup?.truncated" class="muted spaced-in">
      Showing the first {{ reports.rollup.rows.length }} rows. Narrow the range or the grouping to see the rest; the
      total covers every row.
    </p>
  </section>
</template>

<style scoped>
.card-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
}

.card-head h2 {
  margin: 0 0 2px;
  font-size: 1rem;
}

.card-head .muted {
  font-size: 0.8rem;
}

.filters {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 10px;
}

.field.inline {
  gap: 4px;
  font-size: 0.75rem;
}

.field.inline input,
.field.inline select {
  padding: 6px 9px;
  font-size: 0.85rem;
}

.spaced-in {
  margin: 12px 20px;
}

.rollup {
  margin-top: 20px;
}

.name-col {
  text-align: left;
  font-weight: 600;
}

.tz {
  display: block;
  font-size: 0.75rem;
  font-weight: 400;
}

tr.over .remaining {
  color: var(--danger);
  font-weight: 600;
}

.usage-col {
  width: 220px;
}

.usage {
  display: flex;
  align-items: center;
  gap: 8px;
}

.bar {
  flex: 1;
  min-width: 80px;
  height: 8px;
  border-radius: 999px;
  background: var(--locked-soft);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  background: var(--accent);
}

tr.over .bar-fill {
  background: var(--danger);
}

.pct {
  min-width: 48px;
  text-align: right;
  font-size: 0.8rem;
  color: var(--text-2);
}

tfoot th,
tfoot td {
  font-weight: 650;
  background: var(--surface-2);
  border-top: 1px solid var(--border-strong);
}

tfoot th {
  text-align: left;
}
</style>
