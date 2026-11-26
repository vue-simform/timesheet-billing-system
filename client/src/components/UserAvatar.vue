<script setup lang="ts">
import { computed } from 'vue';
import { colorFor, initials } from '@/utils/identity';

const props = defineProps<{ id: string; name: string; small?: boolean }>();

const bg = computed(() => colorFor(props.id));
</script>

<template>
  <span class="avatar" :class="{ sm: small }" :style="{ background: bg }" aria-hidden="true">{{ initials(name) }}</span>
</template>
