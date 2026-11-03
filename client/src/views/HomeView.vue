<script setup lang="ts">
import { onMounted } from 'vue';
import { storeToRefs } from 'pinia';
import { useHealthStore } from '@/stores/health';

const health = useHealthStore();
const { data, error, loading } = storeToRefs(health);

onMounted(health.check);
</script>

<template>
  <section class="card">
    <h1>Timesheets &amp; Project Billing</h1>
    <p class="muted">Phase 0 skeleton: Vue 3 + Vite + Pinia + Vue Router talking to Express.</p>

    <div class="status">
      <span class="label">API health</span>
      <span v-if="loading">checking…</span>
      <span v-else-if="error" class="pill bad">unreachable ({{ error }})</span>
      <template v-else-if="data">
        <span :class="['pill', data.status === 'ok' ? 'good' : 'bad']">{{ data.status }}</span>
        <span class="muted">database: {{ data.database }} · uptime {{ data.uptimeSeconds }}s</span>
      </template>
      <button type="button" @click="health.check">Recheck</button>
    </div>
  </section>
</template>

<style scoped>
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 24px;
}
h1 {
  margin: 0 0 4px;
  font-size: 1.4rem;
}
.status {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 20px;
  flex-wrap: wrap;
}
.label {
  font-weight: 600;
}
.pill {
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.85rem;
  font-weight: 600;
}
.good {
  background: #dcfce7;
  color: #166534;
}
.bad {
  background: #fee2e2;
  color: #991b1b;
}
</style>
