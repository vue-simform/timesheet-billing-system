<template>
  <div class="layout">
    <header class="topbar">
      <RouterLink to="/" class="brand">Timesheets &amp; Billing</RouterLink>
      <nav class="nav">
        <RouterLink to="/">Home</RouterLink>
        <!-- Phase 1+: Timesheet, Approvals, Lock periods, Reports (by role) -->
      </nav>
      <div class="user"><!-- Phase 1: user name + role --></div>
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
.nav a.router-link-exact-active {
  color: var(--accent);
}
.content {
  flex: 1;
  padding: 24px;
  max-width: 1100px;
  width: 100%;
  margin: 0 auto;
}
</style>
