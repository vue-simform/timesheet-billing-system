<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import AppIcon from '@/components/AppIcon.vue';
import { useProjectsStore } from '@/stores/projects';
import { useTimesheetStore } from '@/stores/timesheet';
import type { Entry } from '@/types/entries';
import { apiErrorMessage } from '@/utils/apiError';
import { formatDay, isValidDate } from '@/utils/dates';
import { colorFor } from '@/utils/identity';

export interface DialogTarget {
  entry: Entry | null; // null = new entry
  projectId: string;
  taskId: string;
  workDate: string;
}

const NOTE_MAX = 500;
// Most entries are one of a handful of values; the chips save typing for those.
const QUICK_HOURS = [0.5, 1, 2, 4, 8];

const props = defineProps<{ target: DialogTarget | null }>();
const emit = defineEmits<{ close: [] }>();

const projects = useProjectsStore();
const timesheet = useTimesheetStore();

const dialog = ref<HTMLDialogElement | null>(null);
const projectId = ref('');
const taskId = ref('');
const workDate = ref('');
const hours = ref<number | null>(null);
const billable = ref(true);
const note = ref('');
const busy = ref(false);
const error = ref<string | null>(null);
const confirmingDelete = ref(false);

const isEdit = computed(() => props.target?.entry != null);
const tasks = computed(() => projects.project(projectId.value)?.tasks ?? []);
const projectTimezone = computed(() => projects.project(projectId.value)?.timezone);

// Mirrors the server rules so the user gets instant feedback; the server still validates everything.
const hoursError = computed(() => {
  const h = hours.value;
  if (h === null || Number.isNaN(h)) return 'Enter the hours you worked';
  if (h <= 0 || h > 24) return 'Hours must be more than 0 and at most 24';
  if (Math.round(h * 4) !== h * 4) return 'Use quarter-hour steps (e.g. 1.25, 1.5, 1.75)';
  return null;
});
const canSave = computed(
  () => !busy.value && !hoursError.value && !!projectId.value && !!taskId.value && isValidDate(workDate.value),
);

watch(
  () => props.target,
  async (t) => {
    if (!t) {
      dialog.value?.close();
      return;
    }
    projectId.value = t.projectId;
    taskId.value = t.taskId;
    workDate.value = t.workDate;
    hours.value = t.entry?.hours ?? null;
    billable.value = t.entry?.billable ?? true;
    note.value = t.entry?.note ?? '';
    error.value = null;
    confirmingDelete.value = false;
    await nextTick();
    if (!dialog.value?.open) dialog.value?.showModal();
  },
);

function onProjectChange() {
  taskId.value = tasks.value[0]?.id ?? '';
}

async function onSave() {
  if (!canSave.value || !props.target) return;
  busy.value = true;
  error.value = null;
  try {
    await timesheet.save(
      {
        projectId: projectId.value,
        taskId: taskId.value,
        workDate: workDate.value,
        hours: hours.value!,
        billable: billable.value,
        note: note.value.trim() || null,
      },
      props.target.entry?.id,
    );
    emit('close');
  } catch (err) {
    error.value = apiErrorMessage(err);
  } finally {
    busy.value = false;
  }
}

async function onDelete() {
  const id = props.target?.entry?.id;
  if (!id || busy.value) return;
  // Two-step delete: the first click asks, the second one deletes.
  if (!confirmingDelete.value) {
    confirmingDelete.value = true;
    return;
  }
  busy.value = true;
  error.value = null;
  try {
    await timesheet.remove(id);
    emit('close');
  } catch (err) {
    error.value = apiErrorMessage(err);
  } finally {
    busy.value = false;
    confirmingDelete.value = false;
  }
}
</script>

<template>
  <dialog ref="dialog" class="entry-dialog" aria-labelledby="entry-dialog-title" @close="emit('close')">
    <form v-if="target" method="dialog" novalidate @submit.prevent="onSave">
      <header class="dialog-header">
        <div>
          <h2 id="entry-dialog-title">{{ isEdit ? 'Edit time entry' : 'Log time' }}</h2>
          <p class="muted">{{ isValidDate(workDate) ? formatDay(workDate) : 'Pick a date' }}</p>
        </div>
        <button type="button" class="ghost icon-only" title="Close" @click="emit('close')">
          <AppIcon name="x" />
          <span class="sr-only">Close</span>
        </button>
      </header>

      <div class="dialog-body">
        <label class="field">
          <span>Project</span>
          <span class="select-with-dot">
            <span class="project-dot" :style="{ background: colorFor(projectId) }" aria-hidden="true" />
            <select v-model="projectId" required @change="onProjectChange">
              <option v-for="p in projects.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </span>
          <span v-if="projectTimezone" class="hint">
            Dates follow the project's timezone: <strong>{{ projectTimezone }}</strong>
          </span>
        </label>

        <label class="field">
          <span>Task</span>
          <select v-model="taskId" required>
            <option v-for="t in tasks" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </label>

        <div class="row">
          <label class="field">
            <span>Date</span>
            <input v-model="workDate" type="date" required />
          </label>
          <label class="field">
            <span>Hours</span>
            <input
              v-model.number="hours"
              type="number"
              min="0.25"
              max="24"
              step="0.25"
              inputmode="decimal"
              placeholder="0.00"
              required
              autofocus
            />
          </label>
        </div>

        <div class="quick" role="group" aria-label="Quick hours">
          <button
            v-for="h in QUICK_HOURS"
            :key="h"
            type="button"
            class="chip"
            :class="{ active: hours === h }"
            @click="hours = h"
          >
            {{ h }} h
          </button>
        </div>
        <span v-if="hours !== null && hoursError" class="field-error">{{ hoursError }}</span>

        <label class="switch-row">
          <span class="switch">
            <input v-model="billable" type="checkbox" role="switch" />
            <span class="track" aria-hidden="true" />
          </span>
          <span>
            <strong>Billable</strong>
            <span class="hint">{{ billable ? 'Charged to the client' : 'Internal time, not invoiced' }}</span>
          </span>
        </label>

        <label class="field">
          <span>Note <span class="hint">(optional)</span></span>
          <textarea v-model="note" rows="2" :maxlength="NOTE_MAX" placeholder="What did you work on?" />
          <span class="hint counter">{{ note.length }} / {{ NOTE_MAX }}</span>
        </label>

        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      </div>

      <footer class="dialog-footer">
        <button
          v-if="isEdit"
          type="button"
          :class="confirmingDelete ? 'danger' : 'danger-outline'"
          :disabled="busy"
          @click="onDelete"
        >
          {{ confirmingDelete ? 'Click again to delete' : 'Delete' }}
        </button>
        <span class="spacer" />
        <button type="button" :disabled="busy" @click="emit('close')">Cancel</button>
        <button type="submit" class="primary" :disabled="!canSave">
          {{ busy ? 'Saving…' : isEdit ? 'Save changes' : 'Log time' }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.entry-dialog {
  width: min(480px, calc(100vw - 32px));
  border: none;
  border-radius: 12px;
  padding: 0;
  box-shadow: var(--shadow-lg);
  color: var(--text);
}

.entry-dialog::backdrop {
  background: rgb(16 24 40 / 0.45);
}

.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding: 18px 20px 14px;
  border-bottom: 1px solid var(--border);
}

h2 {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 650;
}

.dialog-header p {
  margin: 2px 0 0;
  font-size: 0.875rem;
}

.dialog-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px 20px;
}

.select-with-dot {
  position: relative;
  display: flex;
}

.select-with-dot select {
  flex: 1;
  padding-left: 28px;
}

.project-dot {
  position: absolute;
  left: 11px;
  top: 50%;
  width: 9px;
  height: 9px;
  margin-top: -4.5px;
  border-radius: 2px;
  pointer-events: none;
}

.row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.quick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: -6px;
}

.chip {
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 0.8rem;
  box-shadow: none;
}

.chip.active {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
}

.field-error {
  margin-top: -8px;
}

.switch-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  cursor: pointer;
}

.switch-row > span:last-child {
  display: flex;
  flex-direction: column;
  font-size: 0.875rem;
}

.switch {
  position: relative;
  flex: none;
  width: 36px;
  height: 20px;
  margin-top: 1px;
}

.switch input {
  position: absolute;
  inset: 0;
  opacity: 0;
  margin: 0;
  cursor: pointer;
}

.track {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: #d0d5dd;
  transition: background-color 0.15s;
}

.track::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: var(--shadow-sm);
  transition: transform 0.15s;
}

.switch input:checked + .track {
  background: var(--accent);
}

.switch input:checked + .track::after {
  transform: translateX(16px);
}

.switch input:focus-visible + .track {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.counter {
  align-self: flex-end;
  margin-top: -2px;
}

.dialog-footer {
  display: flex;
  gap: 8px;
  padding: 14px 20px;
  border-top: 1px solid var(--border);
  background: var(--surface-2);
  border-radius: 0 0 12px 12px;
}

.spacer {
  flex: 1;
}
</style>
