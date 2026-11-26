import type { Role } from '@/types/auth';

/**
 * One-click sign-in for the seeded demo users (server/src/scripts/seed.ts).
 *
 * Only shown in `npm run dev` or when the image is built with VITE_DEMO_LOGIN=true
 * (docker-compose sets it, next to SEED_DEMO_DATA). Vite replaces both flags at build
 * time, so in any other build this list is empty and the minifier drops the shared
 * demo password from the bundle entirely.
 */

export interface DemoAccount {
  email: string;
  name: string;
  role: Role;
  detail: string;
}

const DEMO_PASSWORD = 'Demo@Pass2026';

export const DEMO_LOGIN_ENABLED = import.meta.env.DEV || import.meta.env.VITE_DEMO_LOGIN === 'true';

export const DEMO_ACCOUNTS: DemoAccount[] = DEMO_LOGIN_ENABLED
  ? [
      { email: 'asha@example.com', name: 'Asha Rao', role: 'CONTRIBUTOR', detail: 'Team A · Kolkata' },
      { email: 'gita@example.com', name: 'Gita Nair', role: 'CONTRIBUTOR', detail: 'Team A · empty timesheet' },
      { email: 'ben@example.com', name: 'Ben Carter', role: 'CONTRIBUTOR', detail: 'Team A · New York' },
      { email: 'chloe@example.com', name: 'Chloe Martin', role: 'CONTRIBUTOR', detail: 'Team A · London' },
      { email: 'dev@example.com', name: 'Dev Patel', role: 'CONTRIBUTOR', detail: 'Team B · Kolkata' },
      { email: 'elena@example.com', name: 'Elena Rossi', role: 'CONTRIBUTOR', detail: 'Team B · London' },
      { email: 'farid@example.com', name: 'Farid Khan', role: 'CONTRIBUTOR', detail: 'Team B · Sydney' },
      { email: 'manager.a@example.com', name: 'Maya Manager', role: 'MANAGER', detail: 'Manages team A' },
      { email: 'manager.b@example.com', name: 'Marco Manager', role: 'MANAGER', detail: 'Manages team B' },
      { email: 'finance@example.com', name: 'Fiona Finance', role: 'FINANCE', detail: 'Locks periods' },
    ]
  : [];

export const demoPassword = (): string => (DEMO_LOGIN_ENABLED ? DEMO_PASSWORD : '');
