import type { CookieOptions } from 'express';
import { env } from '../config/env';

// The JWT lives only in this httpOnly cookie, so page JavaScript (and any XSS) can never read it.
export const AUTH_COOKIE = 'ts_session';

export const authCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'strict',
  path: '/api',
  maxAge: env.JWT_TTL_MINUTES * 60_000,
};

// clearCookie must match path/sameSite/secure or the browser keeps the cookie.
export const clearAuthCookieOptions: CookieOptions = {
  httpOnly: authCookieOptions.httpOnly,
  secure: authCookieOptions.secure,
  sameSite: authCookieOptions.sameSite,
  path: authCookieOptions.path,
};
