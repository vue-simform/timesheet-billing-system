import axios from 'axios';

// Relative "/api" works both with the Vite dev proxy and behind nginx in Docker.
export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 15_000,
  // Auth is an httpOnly cookie set by the server; JS never touches the token.
  withCredentials: true,
});

// Phase 1: response interceptor clears the auth store and redirects to /login on 401.
