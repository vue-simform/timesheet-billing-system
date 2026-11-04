import type { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import { authUser } from '../middleware/auth';
import { AUTH_COOKIE, authCookieOptions, clearAuthCookieOptions } from '../utils/authCookie';
import type { LoginInput } from '../validators/auth.validators';

export async function login(req: Request, res: Response) {
  const { email, password } = req.body as LoginInput;
  const { user, token } = await authService.login(email, password);
  // The token goes only into the httpOnly cookie, never into the response body.
  res.cookie(AUTH_COOKIE, token, authCookieOptions);
  res.json({ data: { user } });
}

export function logout(_req: Request, res: Response) {
  res.clearCookie(AUTH_COOKIE, clearAuthCookieOptions);
  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  const user = await authService.getCurrentUser(authUser(req).id);
  res.json({ data: { user } });
}
