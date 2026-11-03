import { createRouter, createWebHistory } from 'vue-router';

// Views are lazy-loaded so each page ships as its own chunk.
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    // Phase 1: /login + auth guard; per-role home pages
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
