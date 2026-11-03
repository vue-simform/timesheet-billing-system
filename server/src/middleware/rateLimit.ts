import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env';

const skipInTests = () => env.NODE_ENV === 'test';

// Baseline protection for every API route.
export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTests,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, slow down' } },
});

// Brute-force protection for POST /api/auth/login (wired in Phase 1).
// Only failed attempts count, so a user who logs in successfully isn't penalised.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  skip: skipInTests,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many login attempts, try again later' } },
});
