<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { ROLE_LABELS, type Role } from '@/types/auth';

interface NavItem {
  to: string;
  label: string;
  roles: Role[];
}

// Phase 3+ adds approvals/reports links here; visibility is UX only, the API enforces access.
const NAV: NavItem[] = [
  { to: '/timesheet', label: 'My timesheet', roles: ['CONTRIBUTOR'] },
  { to: '/approvals', label: 'Approvals', roles: ['MANAGER'] },
  { to: '/finance', label: 'Lock periods', roles: ['FINANCE'] },
];

const auth = useAuthStore();
const router = useRouter();
const loggingOut = ref(false);

const navItems = computed(() => NAV.filter((item) => auth.user && item.roles.includes(auth.user.role)));

async function onLogout() {
  loggingOut.value = true;
  try {
    await auth.logout();
  } finally {
    loggingOut.value = false;
    await router.push({ name: 'login' });
  }
}
</script>

<template>
  <div class="layout">
    <header class="topbar">
      <RouterLink to="/" class="brand">Timesheets &amp; Billing</RouterLink>
      <nav class="nav" aria-label="Main">
        <RouterLink v-for="item in navItems" :key="item.to" :to="item.to">{{ item.label }}</RouterLink>
      </nav>
      <div v-if="auth.user" class="user">
        <span class="user-name">{{ auth.user.name }}</span>
        <span class="role-badge" :data-role="auth.user.role">{{ ROLE_LABELS[auth.user.role] }}</span>
        <button type="button" :disabled="loggingOut" @click="onLogout">Sign out</button>
      </div>
    </header>
    <main class="content">
      <slot />
    </main>
  </div>
</template>

<style scoped>
.layout {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.topbar {
  display: flex;
  align-items: center;
  gap: 24px;
  padding: 12px 24px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}
.brand {
  font-weight: 600;
  color: var(--text);
  text-decoration: none;
}
.nav {
  display: flex;
  gap: 16px;
  flex: 1;
}
.nav a {
  color: var(--muted);
  text-decoration: none;
}
.nav a.router-link-active {
  color: var(--accent);
  font-weight: 600;
}
.user {
  display: flex;
  align-items: center;
  gap: 10px;
}
.user-name {
  font-weight: 500;
}
.role-badge {
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 600;
  background: #e0e7ff;
  color: #3730a3;
}
.role-badge[data-role='MANAGER'] {
  background: #fef3c7;
  color: #92400e;
}
.role-badge[data-role='FINANCE'] {
  background: #dcfce7;
  color: #166534;
}
.content {
  flex: 1;
  padding: 24px;
  max-width: 1100px;
  width: 100%;
  margin: 0 auto;
}
</style>
