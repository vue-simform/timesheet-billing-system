import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { router } from './router';
import { onSessionExpired } from './api/http';
import { useAuthStore } from './stores/auth';
import './styles.css';

const app = createApp(App).use(createPinia()).use(router);

// Any 401 from a protected call means the cookie expired or was cleared: drop the profile and go to login.
onSessionExpired(() => {
  useAuthStore().clear();
  const current = router.currentRoute.value;
  if (current.name !== 'login') {
    void router.push({ name: 'login', query: { redirect: current.fullPath } });
  }
});

app.mount('#app');
