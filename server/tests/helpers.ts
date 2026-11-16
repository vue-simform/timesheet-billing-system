import request from 'supertest';
import type { Express } from 'express';
import { DEMO_PASSWORD } from '../src/scripts/seed';
import { AUTH_COOKIE } from '../src/utils/authCookie';

export const USERS = {
  finance: 'finance@example.com',
  managerA: 'manager.a@example.com',
  managerB: 'manager.b@example.com',
  contributorA: 'asha@example.com',
  contributorB: 'dev@example.com',
} as const;

export function setCookies(res: request.Response): string[] {
  const raw = res.headers['set-cookie'] as unknown;
  if (Array.isArray(raw)) return raw as string[];
  return typeof raw === 'string' ? [raw] : [];
}

// Logs in and returns a ready-to-send Cookie header value (avoids relying on Secure-cookie jars over HTTP).
export async function loginAs(app: Express, email: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password: DEMO_PASSWORD });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
  const cookie = setCookies(res).find((c) => c.startsWith(`${AUTH_COOKIE}=`));
  if (!cookie) throw new Error('no auth cookie set');
  return cookie.split(';')[0];
}
