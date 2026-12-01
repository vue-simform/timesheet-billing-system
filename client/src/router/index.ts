import { createRouter, createWebHistory, type RouteLocationRaw } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import type { Role } from '@/types/auth';

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean;
    roles?: Role[];
    title?: string;
  }
}

const ROLE_HOME: Record<Role, string> = {
  CONTRIBUTOR: 'timesheet',
  MANAGER: 'approvals',
  FINANCE: 'finance',
};

export function homeFor(role: Role): RouteLocationRaw {
  return { name: ROLE_HOME[role] };
}

// Only same-app paths are allowed as post-login redirects (blocks open redirects like //evil.com).
function safeRedirect(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null;
}

// Views are lazy-loaded so each page ships as its own chunk.
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { public: true, title: 'Sign in' } },
    { path: '/', name: 'home', component: { render: () => null } },
    {
      path: '/timesheet',
      name: 'timesheet',
      component: () => import('@/views/TimesheetView.vue'),
      meta: { roles: ['CONTRIBUTOR'], title: 'My timesheet' },
    },
    {
      path: '/approvals',
      name: 'approvals',
      component: () => import('@/views/ApprovalsView.vue'),
      meta: { roles: ['MANAGER'], title: 'Approvals' },
    },
    {
      path: '/finance',
      name: 'finance',
      component: () => import('@/views/FinanceView.vue'),
      meta: { roles: ['FINANCE'], title: 'Finance' },
    },
    {
      path: '/reports',
      name: 'reports',
      component: () => import('@/views/ReportsView.vue'),
      meta: { roles: ['MANAGER', 'FINANCE'], title: 'Reports' },
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

// UX only: the server enforces every permission independently.
router.beforeEach(async (to) => {
  const auth = useAuthStore();
  await auth.ensureSession();
  const user = auth.user;

  if (to.meta.public) {
    return user ? homeFor(user.role) : true;
  }
  if (!user) {
    return { name: 'login', query: to.fullPath === '/' ? {} : { redirect: to.fullPath } };
  }
  if (to.name === 'home' || (to.meta.roles && !to.meta.roles.includes(user.role))) {
    return homeFor(user.role);
  }
  return true;
});

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title} · Timesheets` : 'Timesheets & Billing';
});

export function postLoginTarget(redirect: unknown, role: Role): RouteLocationRaw {
  return safeRedirect(redirect) ?? homeFor(role);
}
