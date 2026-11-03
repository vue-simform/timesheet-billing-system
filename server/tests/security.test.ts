import request from 'supertest';
import { vi } from 'vitest';
import { createApp } from '../src/app';

vi.mock('../src/lib/prisma', () => ({
  prisma: { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) },
}));

const app = createApp();

describe('security headers', () => {
  it('hides the framework and sets helmet headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
  });
});

describe('request id', () => {
  it('generates one when none is sent', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reuses a well-formed incoming id', async () => {
    const res = await request(app).get('/api/health').set('X-Request-Id', 'abc-123');
    expect(res.headers['x-request-id']).toBe('abc-123');
  });

  it('replaces an unsafe incoming id', async () => {
    const res = await request(app).get('/api/health').set('X-Request-Id', '<script>alert(1)</script>');
    expect(res.headers['x-request-id']).not.toContain('<');
  });
});

describe('CORS', () => {
  it('allows a configured origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('does not allow an unknown origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('CSRF origin check', () => {
  it('blocks a write from a foreign origin', async () => {
    const res = await request(app).post('/api/health').set('Origin', 'https://evil.example').send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('lets a write from an allowed origin through to routing', async () => {
    const res = await request(app).post('/api/health').set('Origin', 'http://localhost:5173').send({});
    expect(res.status).toBe(404);
  });

  it('lets reads from any origin through (no cookie-changing side effects)', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.status).toBe(200);
  });
});

describe('auth cookie options', () => {
  it('are httpOnly, SameSite=Strict, scoped to /api', async () => {
    const { authCookieOptions } = await import('../src/utils/authCookie');
    expect(authCookieOptions).toMatchObject({ httpOnly: true, sameSite: 'strict', path: '/api' });
  });
});

describe('body limits', () => {
  it('rejects bodies over 100kb with 413', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ blob: 'x'.repeat(110 * 1024) }));
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
