<script setup lang="ts">
import PlaceholderCard from '@/components/PlaceholderCard.vue';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
</script>

<template>
  <PlaceholderCard
    :title="`Hi ${auth.user?.name}, here's your week`"
    phase="Phase 2"
    description="Weekly grid of projects and tasks (Mon–Sun) where you log hours, mark billable work, and submit the week."
  />
</template>
