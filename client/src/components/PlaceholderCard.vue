<script setup lang="ts">
defineProps<{
  title: string;
  phase: string;
  description: string;
}>();
</script>

<template>
  <section class="card">
    <h1>{{ title }}</h1>
    <p class="muted">{{ description }}</p>
    <p class="phase">Coming in {{ phase }}</p>
  </section>
</template>

<style scoped>
h1 {
  margin: 0 0 6px;
  font-size: 1.4rem;
}
.phase {
  display: inline-block;
  margin: 12px 0 0;
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--bg);
  border: 1px solid var(--border);
  font-size: 0.85rem;
}
</style>
