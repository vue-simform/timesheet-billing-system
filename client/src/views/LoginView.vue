<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { postLoginTarget } from '@/router';
import { apiErrorMessage } from '@/utils/apiError';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const email = ref('');
const password = ref('');
const submitting = ref(false);
const error = ref<string | null>(null);

async function onSubmit() {
  if (submitting.value) return;
  submitting.value = true;
  error.value = null;
  try {
    await auth.login(email.value, password.value);
    password.value = '';
    await router.replace(postLoginTarget(route.query.redirect, auth.user!.role));
  } catch (e) {
    error.value = apiErrorMessage(e);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <main class="login-page">
    <form class="card login-card" novalidate @submit.prevent="onSubmit">
      <h1>Sign in</h1>
      <p class="muted">Timesheets &amp; Project Billing</p>

      <label class="field">
        <span>Email</span>
        <input v-model.trim="email" type="email" name="email" autocomplete="username" maxlength="254" required />
      </label>

      <label class="field">
        <span>Password</span>
        <input
          v-model="password"
          type="password"
          name="password"
          autocomplete="current-password"
          maxlength="128"
          required
        />
      </label>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <button type="submit" class="primary" :disabled="submitting || !email || !password">
        {{ submitting ? 'Signing in…' : 'Sign in' }}
      </button>
    </form>
  </main>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 16px;
}
.login-card {
  width: 100%;
  max-width: 380px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
h1 {
  margin: 0;
  font-size: 1.4rem;
}
.muted {
  margin: -8px 0 4px;
}
</style>
