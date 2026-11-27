import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { Role } from '@prisma/client';
import { createApp } from '../src/app';
import { requireAuth, requireRole } from '../src/middleware/auth';
import { errorHandler } from '../src/middleware/errorHandler';
import { DEMO_PASSWORD } from '../src/scripts/seed';
import { AUTH_COOKIE } from '../src/utils/authCookie';
import { signToken } from '../src/utils/jwt';
import { loginAs, setCookies, USERS } from './helpers';
import cookieParser from 'cookie-parser';

const app = createApp();

describe('POST /api/auth/login', () => {
  it('sets an httpOnly, Secure, SameSite=Strict cookie and returns the user without a token', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: USERS.contributorA, password: DEMO_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: USERS.contributorA, role: 'CONTRIBUTOR' });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/eyJ/); // no JWT anywhere in the body

    const cookie = setCookies(res).find((c) => c.startsWith(`${AUTH_COOKIE}=`));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api/i);
  });

  it('normalises email case and whitespace', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: '  ASHA@Example.com ', password: DEMO_PASSWORD });
    expect(res.status).toBe(200);
  });

  it('returns the same generic 401 for a wrong password and an unknown email', async () => {
    const wrongPassword = await request(app).post('/api/auth/login').send({ email: USERS.contributorA, password: 'nope' });
    const unknownEmail = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'nope' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(setCookies(wrongPassword)).toHaveLength(0);
  });

  it.each([
    ['missing body', undefined],
    ['invalid email', { email: 'not-an-email', password: 'x' }],
    ['empty password', { email: USERS.contributorA, password: '' }],
    ['oversized password', { email: USERS.contributorA, password: 'x'.repeat(129) }],
    ['unknown extra field', { email: USERS.contributorA, password: DEMO_PASSWORD, role: 'FINANCE' }],
  ])('returns 400 for %s', async (_label, body) => {
    const res = await request(app).post('/api/auth/login').send(body as object);
    expect(res.status).toBe(400);
  });
});

describe('GET /api/auth/me', () => {
  it('returns the current user for a valid cookie', async () => {
    const cookie = await loginAs(app, USERS.managerA);
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: USERS.managerA, role: 'MANAGER' });
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('returns 401 without a cookie', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('ignores a valid token sent in the Authorization header', async () => {
    const cookie = await loginAs(app, USERS.managerA);
    const token = cookie.split('=')[1];
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('rejects a tampered token', async () => {
    const cookie = await loginAs(app, USERS.contributorA);
    const res = await request(app).get('/api/auth/me').set('Cookie', `${cookie.slice(0, -2)}xx`);
    expect(res.status).toBe(401);
  });

  it('rejects an unsigned (alg: none) token', async () => {
    const forged = jwt.sign({ role: 'FINANCE' }, '', {
      algorithm: 'none',
      subject: '00000000-0000-4000-8000-000000000000',
      issuer: 'timesheet-api',
      audience: 'timesheet-web',
    });
    const res = await request(app).get('/api/auth/me').set('Cookie', `${AUTH_COOKIE}=${forged}`);
    expect(res.status).toBe(401);
  });

  it('rejects a token signed with a different secret', async () => {
    const forged = jwt.sign({ role: 'FINANCE' }, 'some-other-secret-that-is-long-enough!!', {
      algorithm: 'HS256',
      subject: '00000000-0000-4000-8000-000000000000',
      issuer: 'timesheet-api',
      audience: 'timesheet-web',
    });
    const res = await request(app).get('/api/auth/me').set('Cookie', `${AUTH_COOKIE}=${forged}`);
    expect(res.status).toBe(401);
  });

  it('returns 401 for a well-signed token whose user no longer exists', async () => {
    const token = signToken({ id: '00000000-0000-4000-8000-000000000000', role: Role.FINANCE });
    const res = await request(app).get('/api/auth/me').set('Cookie', `${AUTH_COOKIE}=${token}`);
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('clears the auth cookie', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(204);
    const cleared = setCookies(res).find((c) => c.startsWith(`${AUTH_COOKIE}=`));
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/i);
    expect(cleared).toMatch(/Path=\/api/i);
  });
});

describe('requireRole', () => {
  const guarded = express();
  guarded.use(cookieParser());
  guarded.get('/finance-only', requireAuth, requireRole(Role.FINANCE), (_req, res) => {
    res.json({ ok: true });
  });
  guarded.use(errorHandler);

  it('allows the listed role', async () => {
    const res = await request(guarded).get('/finance-only').set('Cookie', await loginAs(app, USERS.finance));
    expect(res.status).toBe(200);
  });

  it('returns 403 for other roles', async () => {
    const res = await request(guarded).get('/finance-only').set('Cookie', await loginAs(app, USERS.contributorA));
    expect(res.status).toBe(403);
  });

  it('returns 401 when not logged in', async () => {
    const res = await request(guarded).get('/finance-only');
    expect(res.status).toBe(401);
  });
});

// Plan §6 "No anonymous path": every protected route must 401 without a cookie. Extend this list each phase.
describe('no anonymous access', () => {
  const someId = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
  const protectedRoutes: [method: 'get' | 'post' | 'patch' | 'delete', path: string][] = [
    ['get', '/api/auth/me'],
    ['get', '/api/projects'],
    ['get', '/api/entries?from=2026-10-19&to=2026-10-25'],
    ['post', '/api/entries'],
    ['get', `/api/entries/${someId}`],
    ['patch', `/api/entries/${someId}`],
    ['delete', `/api/entries/${someId}`],
    ['get', '/api/submissions/week?weekStart=2026-10-19'],
    ['post', '/api/submissions'],
    ['get', '/api/submissions'],
    ['get', `/api/submissions/${someId}`],
    ['post', `/api/submissions/${someId}/approve`],
    ['post', `/api/submissions/${someId}/reject`],
    ['get', '/api/locks?year=2026'],
    ['get', '/api/locks/pending?month=2026-10'],
    ['post', '/api/locks'],
    ['post', `/api/locks/${someId}/unlock`],
    ['get', '/api/reports/rollup?groupBy=project&from=2026-10&to=2026-10'],
    ['get', '/api/reports/budget'],
  ];

  it.each(protectedRoutes)('%s %s returns 401 without a token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
  });
});
