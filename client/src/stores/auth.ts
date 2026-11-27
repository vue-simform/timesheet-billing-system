import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import * as authApi from '@/api/auth.api';
import type { User } from '@/types/auth';
import { useApprovalsStore } from './approvals';
import { useLocksStore } from './locks';
import { useProjectsStore } from './projects';
import { useReportsStore } from './reports';
import { useTimesheetStore } from './timesheet';

// Holds only the user profile. The session itself is the httpOnly cookie, which JS cannot read.
export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null);
  let sessionCheck: Promise<void> | null = null;

  const isAuthenticated = computed(() => user.value !== null);

  // Restores the session on first navigation (e.g. after a page refresh). Runs at most once.
  function ensureSession(): Promise<void> {
    sessionCheck ??= authApi
      .fetchMe()
      .then((u) => {
        user.value = u;
      })
      .catch(() => {
        user.value = null;
      });
    return sessionCheck;
  }

  async function login(email: string, password: string) {
    user.value = await authApi.login(email, password);
    sessionCheck = Promise.resolve();
  }

  async function logout() {
    try {
      await authApi.logout();
    } finally {
      clear();
    }
  }

  // Drops the profile and every per-user cache, so the next user never sees the previous one's data.
  function clear() {
    user.value = null;
    sessionCheck = Promise.resolve();
    useProjectsStore().reset();
    useTimesheetStore().reset();
    useApprovalsStore().reset();
    useLocksStore().reset();
    useReportsStore().reset();
  }

  return { user, isAuthenticated, ensureSession, login, logout, clear };
});
