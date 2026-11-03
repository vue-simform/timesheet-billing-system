import { defineStore } from 'pinia';
import { ref } from 'vue';
import { http } from '@/api/http';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  database: 'up' | 'down';
  uptimeSeconds: number;
  timestamp: string;
}

export const useHealthStore = defineStore('health', () => {
  const data = ref<HealthResponse | null>(null);
  const error = ref<string | null>(null);
  const loading = ref(false);

  async function check() {
    loading.value = true;
    error.value = null;
    try {
      const res = await http.get<HealthResponse>('/health', { validateStatus: (s) => s === 200 || s === 503 });
      data.value = res.data;
    } catch (e) {
      data.value = null;
      error.value = e instanceof Error ? e.message : 'API unreachable';
    } finally {
      loading.value = false;
    }
  }

  return { data, error, loading, check };
});
