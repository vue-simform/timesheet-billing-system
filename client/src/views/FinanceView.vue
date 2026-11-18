<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue';
</script>

<template>
  <header class="page-header">
    <div>
      <h1>Period locks</h1>
      <p>Lock a month once it has been invoiced. After that, no one can create, edit or delete entries dated in it.</p>
    </div>
  </header>

  <section class="card empty-card">
    <AppIcon name="lock" :size="28" />
    <strong>Locking isn't switched on yet</strong>
    <p class="muted">
      The database guard and the lock screen ship in the next release. Until then every month stays open for edits.
    </p>
  </section>
</template>

<style scoped>
.empty-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 48px 24px;
  text-align: center;
  color: var(--muted);
}

.empty-card strong {
  color: var(--text);
  font-size: 1rem;
}

.empty-card p {
  margin: 0;
  max-width: 440px;
}
</style>
