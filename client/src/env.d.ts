/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  // "true" shows the one-click demo accounts on the login page (demo builds only).
  readonly VITE_DEMO_LOGIN?: string;
}
