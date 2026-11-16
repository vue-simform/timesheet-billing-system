import type { Request, RequestHandler } from 'express';
import type { Role } from '@prisma/client';
import { AUTH_COOKIE } from '../utils/authCookie';
import { HttpError } from '../utils/HttpError';
import { verifyToken, type AuthUser } from '../utils/jwt';

// Token is read only from the httpOnly cookie; Authorization headers and query strings are ignored.
export const requireAuth: RequestHandler = (req, _res, next) => {
  const token: unknown = req.cookies?.[AUTH_COOKIE];
  const user = typeof token === 'string' ? verifyToken(token) : null;
  if (!user) {
    next(HttpError.unauthorized());
    return;
  }
  req.user = user;
  next();
};

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(HttpError.unauthorized());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(HttpError.forbidden('Your role cannot perform this action'));
      return;
    }
    next();
  };
}

// For handlers behind requireAuth: returns the authenticated user or throws 401.
export function authUser(req: Request): AuthUser {
  if (!req.user) throw HttpError.unauthorized();
  return req.user;
}
