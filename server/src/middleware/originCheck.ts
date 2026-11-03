import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { HttpError } from '../utils/HttpError';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// CSRF defence in depth on top of SameSite=Strict: a browser write from a foreign origin is refused.
// Requests without an Origin header (curl, Postman, server-to-server) carry no browser cookies, so they pass.
export const originCheck: RequestHandler = (req, _res, next) => {
  const origin = req.headers.origin;
  if (SAFE_METHODS.has(req.method) || !origin || env.CORS_ORIGINS.includes(origin)) {
    next();
    return;
  }
  next(HttpError.forbidden('Cross-origin request blocked'));
};
