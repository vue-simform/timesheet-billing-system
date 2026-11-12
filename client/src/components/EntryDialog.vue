<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useProjectsStore } from '@/stores/projects';
import { useTimesheetStore } from '@/stores/timesheet';
import type { Entry } from '@/types/entries';
import { apiErrorMessage } from '@/utils/apiError';
import { formatDay, isValidDate } from '@/utils/dates';

export interface DialogTarget {
  entry: Entry | null; // null = new entry
  projectId: string;
  taskId: string;
  workDate: string;
}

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

const isEdit = computed(() => props.target?.entry != null);
const tasks = computed(() => projects.project(projectId.value)?.tasks ?? []);
const projectTimezone = computed(() => projects.project(projectId.value)?.timezone);

// Mirrors the server rules so the user gets instant feedback; the server still validates everything.
const hoursError = computed(() => {
  const h = hours.value;
  if (h === null || Number.isNaN(h)) return 'Enter hours';
  if (h <= 0 || h > 24) return 'Hours must be more than 0 and at most 24';
  if (Math.round(h * 4) !== h * 4) return 'Use 0.25 h steps (e.g. 1.25)';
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
  busy.value = true;
  error.value = null;
  try {
    await timesheet.remove(id);
    emit('close');
  } catch (err) {
    error.value = apiErrorMessage(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <dialog ref="dialog" class="entry-dialog" aria-labelledby="entry-dialog-title" @close="emit('close')">
    <form v-if="target" method="dialog" novalidate @submit.prevent="onSave">
      <h2 id="entry-dialog-title">{{ isEdit ? 'Edit entry' : 'Log time' }}</h2>
      <p class="muted">{{ formatDay(workDate) }}</p>

      <label class="field">
        <span>Project</span>
        <select v-model="projectId" required @change="onProjectChange">
          <option v-for="p in projects.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <small v-if="projectTimezone" class="muted">Dates follow the project's timezone ({{ projectTimezone }})</small>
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
          <input v-model.number="hours" type="number" min="0.25" max="24" step="0.25" inputmode="decimal" required autofocus />
        </label>
      </div>
      <small v-if="hours !== null && hoursError" class="field-error">{{ hoursError }}</small>

      <label class="toggle">
        <input v-model="billable" type="checkbox" />
        <span>Billable</span>
      </label>

      <label class="field">
        <span>Note <span class="muted">(optional)</span></span>
        <textarea v-model="note" rows="2" maxlength="500" />
      </label>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <div class="actions">
        <button v-if="isEdit" type="button" class="danger" :disabled="busy" @click="onDelete">Delete</button>
        <span class="spacer" />
        <button type="button" :disabled="busy" @click="emit('close')">Cancel</button>
        <button type="submit" class="primary" :disabled="!canSave">{{ busy ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.entry-dialog {
  width: min(440px, calc(100vw - 32px));
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0;
}
.entry-dialog::backdrop {
  background: rgb(15 23 42 / 0.4);
}
form {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px;
}
h2 {
  margin: 0;
  font-size: 1.15rem;
}
.muted {
  margin: -6px 0 0;
}
.row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.toggle {
  display: flex;
  align-items: center;
  gap: 8px;
}
.field-error {
  color: #991b1b;
  margin-top: -6px;
}
.actions {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}
.spacer {
  flex: 1;
}
button.danger {
  color: #991b1b;
  border-color: #fecaca;
}
</style>
