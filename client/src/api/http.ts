import axios from 'axios';

// Relative "/api" works both with the Vite dev proxy and behind nginx in Docker.
export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 15_000,
  // Auth is an httpOnly cookie set by the server; JS never touches the token.
  withCredentials: true,
});

// These calls handle their own 401 (bad credentials / no session yet), so they must not trigger a redirect.
const SESSION_PROBES = new Set(['/auth/login', '/auth/me']);

// Called once from main.ts so this module doesn't import the router or stores (avoids cycles).
export function onSessionExpired(handler: () => void) {
  http.interceptors.response.use(undefined, (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && !SESSION_PROBES.has(error.config?.url ?? '')) {
      handler();
    }
    return Promise.reject(error);
  });
}
