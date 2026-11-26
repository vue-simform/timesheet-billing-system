<script setup lang="ts">
import { STATUS_LABELS, type SubmissionStatus } from '@/types/submissions';

defineProps<{ status: SubmissionStatus }>();
</script>

<template>
  <span class="badge" :data-status="status">{{ STATUS_LABELS[status] }}</span>
</template>
