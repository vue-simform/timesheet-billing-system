<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from '@/components/AppIcon.vue';
import UserAvatar from '@/components/UserAvatar.vue';
import { useAuthStore } from '@/stores/auth';
import { postLoginTarget } from '@/router';
import { ROLE_LABELS } from '@/types/auth';
import { apiErrorMessage } from '@/utils/apiError';
import { DEMO_ACCOUNTS, demoPassword, type DemoAccount } from '@/utils/demoAccounts';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const email = ref('');
const password = ref('');
const submitting = ref(false);
const error = ref<string | null>(null);
const submitButton = ref<HTMLButtonElement | null>(null);

// Fills the form only; the user still presses "Sign in", so the real login path is what runs.
async function useDemoAccount(account: DemoAccount) {
  email.value = account.email;
  password.value = demoPassword();
  error.value = null;
  await nextTick();
  submitButton.value?.focus();
}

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
    <section class="intro" aria-hidden="true">
      <div class="intro-brand">
        <span class="brand-mark"><AppIcon name="clock" :size="18" /></span>
        Timesheets
      </div>
      <div class="intro-copy">
        <h2>Hours in, invoices out.</h2>
        <ul>
          <li><AppIcon name="clock" /> Log time per project and task, every day</li>
          <li><AppIcon name="check-circle" /> Weekly sign-off by your manager</li>
          <li><AppIcon name="lock" /> Invoiced months are locked for good</li>
        </ul>
      </div>
      <p class="intro-foot">Internal tool · access is managed by your administrator</p>
    </section>

    <section class="form-side">
      <form class="login-form" novalidate @submit.prevent="onSubmit">
        <div>
          <h1>Sign in</h1>
          <p class="muted">Use your work email and password.</p>
        </div>

        <label class="field">
          <span>Email</span>
          <input
            v-model.trim="email"
            type="email"
            name="email"
            autocomplete="username"
            maxlength="254"
            placeholder="name@example.com"
            required
          />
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

        <button ref="submitButton" type="submit" class="primary submit" :disabled="submitting || !email || !password">
          {{ submitting ? 'Signing in…' : 'Sign in' }}
        </button>

        <p class="help muted">Locked out? Ask your administrator to reset your password.</p>

        <section v-if="DEMO_ACCOUNTS.length" class="demo" aria-labelledby="demo-title">
          <h2 id="demo-title">Demo accounts</h2>
          <p class="muted">Click an account to fill in the form, then press Sign in.</p>
          <ul class="demo-list">
            <li v-for="a in DEMO_ACCOUNTS" :key="a.email">
              <button
                type="button"
                class="demo-account"
                :class="{ active: email === a.email }"
                :aria-pressed="email === a.email"
                :disabled="submitting"
                @click="useDemoAccount(a)"
              >
                <UserAvatar :id="a.email" :name="a.name" small />
                <span class="demo-text">
                  <span class="demo-name">{{ a.name }}</span>
                  <span class="demo-detail">{{ a.detail }}</span>
                </span>
                <span class="role-tag" :data-role="a.role">{{ ROLE_LABELS[a.role] }}</span>
              </button>
            </li>
          </ul>
        </section>
      </form>
    </section>
  </main>
</template>

<style scoped>
.login-page {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  background: var(--surface);
}

.intro {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 40px 48px;
  background: #1d2a4d;
  color: #d0d8ee;
}

.intro-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #fff;
  font-weight: 650;
  font-size: 1.1rem;
}

.brand-mark {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--accent);
  color: #fff;
}

.intro-copy h2 {
  margin: 0 0 24px;
  color: #fff;
  font-size: 2rem;
  font-weight: 650;
  line-height: 1.2;
}

.intro-copy ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.intro-copy li {
  display: flex;
  align-items: center;
  gap: 12px;
}

.intro-copy li svg {
  color: #8aa4ec;
}

.intro-foot {
  margin: 0;
  font-size: 0.8rem;
  color: #8a96b8;
}

.form-side {
  display: grid;
  place-items: center;
  padding: 32px 16px;
}

.login-form {
  width: 100%;
  max-width: 360px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

h1 {
  margin: 0;
  font-size: 1.6rem;
  font-weight: 650;
}

.login-form > div p {
  margin: 6px 0 0;
}

.submit {
  padding: 10px 14px;
  font-size: 0.95rem;
}

.help {
  margin: 0;
  font-size: 0.8rem;
  text-align: center;
}

.demo {
  margin-top: 6px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
}

.demo h2 {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 650;
}

.demo > p {
  margin: 2px 0 10px;
  font-size: 0.8rem;
}

.demo-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.demo-account {
  width: 100%;
  justify-content: flex-start;
  gap: 8px;
  padding: 7px 8px;
  text-align: left;
  box-shadow: none;
}

.demo-account.active {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.demo-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.demo-name {
  font-weight: 600;
  color: var(--text);
  font-size: 0.8rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.demo-detail {
  font-weight: 400;
  font-size: 0.72rem;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.role-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 0.65rem;
  font-weight: 650;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  background: #eef2fd;
  color: var(--accent);
}

.role-tag[data-role='MANAGER'] {
  background: var(--warn-soft);
  color: var(--warn);
}

.role-tag[data-role='FINANCE'] {
  background: var(--ok-soft);
  color: var(--ok);
}

@media (max-width: 420px) {
  .demo-list {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 860px) {
  .login-page {
    grid-template-columns: 1fr;
  }

  .intro {
    display: none;
  }
}
</style>
