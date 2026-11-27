<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon, { type IconName } from '@/components/AppIcon.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { useAuthStore } from '@/stores/auth';
import { ROLE_LABELS, type Role } from '@/types/auth';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  roles: Role[];
}

// Visibility is UX only; the API enforces every role check on its own.
const NAV: NavItem[] = [
  { to: '/timesheet', label: 'My timesheet', icon: 'clock', roles: ['CONTRIBUTOR'] },
  { to: '/approvals', label: 'Approvals', icon: 'inbox', roles: ['MANAGER'] },
  { to: '/finance', label: 'Period locks', icon: 'lock', roles: ['FINANCE'] },
  { to: '/reports', label: 'Reports', icon: 'chart', roles: ['MANAGER', 'FINANCE'] },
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
  <div class="shell">
    <aside class="sidebar">
      <RouterLink to="/" class="brand">
        <span class="brand-mark" aria-hidden="true"><AppIcon name="clock" :size="16" /></span>
        <span>Timesheets</span>
      </RouterLink>

      <nav class="nav" aria-label="Main">
        <RouterLink v-for="item in navItems" :key="item.to" :to="item.to" class="nav-link">
          <AppIcon :name="item.icon" />
          <span>{{ item.label }}</span>
        </RouterLink>
      </nav>

      <div v-if="auth.user" class="account">
        <UserAvatar :id="auth.user.id" :name="auth.user.name" />
        <div class="account-text">
          <span class="account-name">{{ auth.user.name }}</span>
          <span class="account-meta">{{ ROLE_LABELS[auth.user.role] }} · {{ auth.user.timezone }}</span>
        </div>
        <button type="button" class="ghost icon-only" :disabled="loggingOut" title="Sign out" @click="onLogout">
          <AppIcon name="logout" />
          <span class="sr-only">Sign out</span>
        </button>
      </div>
    </aside>

    <main class="content">
      <div class="content-inner">
        <slot />
      </div>
    </main>
  </div>
</template>

<style scoped>
.shell {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 248px 1fr;
}

.sidebar {
  position: sticky;
  top: 0;
  height: 100vh;
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 20px 14px;
  background: var(--surface);
  border-right: 1px solid var(--border);
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px;
  font-weight: 650;
  font-size: 1.05rem;
  color: var(--text);
  text-decoration: none;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--accent);
  color: #fff;
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
}

.nav-link {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  color: var(--text-2);
  font-weight: 500;
  font-size: 0.9rem;
  text-decoration: none;
}

.nav-link svg {
  color: var(--muted);
}

.nav-link:hover {
  background: #f2f4f7;
}

.nav-link.router-link-active {
  background: var(--accent-soft);
  color: var(--accent);
}

.nav-link.router-link-active svg {
  color: var(--accent);
}

.account {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 6px 0;
  border-top: 1px solid var(--border);
}

.account-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.account-name {
  font-weight: 600;
  font-size: 0.875rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-meta {
  font-size: 0.75rem;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.content {
  min-width: 0;
}

.content-inner {
  max-width: 1180px;
  margin: 0 auto;
  padding: 32px 32px 48px;
}

/* Narrow screens: the sidebar becomes a top bar. */
@media (max-width: 860px) {
  .shell {
    grid-template-columns: 1fr;
  }

  .sidebar {
    position: static;
    height: auto;
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    padding: 10px 16px;
    border-right: none;
    border-bottom: 1px solid var(--border);
  }

  .nav {
    flex-direction: row;
    order: 3;
    flex-basis: 100%;
  }

  .account {
    margin-left: auto;
    border-top: none;
    padding: 0;
  }

  .account-text {
    display: none;
  }

  .content-inner {
    padding: 20px 16px 40px;
  }
}
</style>
