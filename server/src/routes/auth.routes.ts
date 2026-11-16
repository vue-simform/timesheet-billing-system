import { Router } from 'express';
import { login, logout, me } from '../controllers/auth.controller';
import { requireAuth } from '../middleware/auth';
import { loginLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { loginSchema } from '../validators/auth.validators';

export const authRouter = Router();

authRouter.post('/login', loginLimiter, validate({ body: loginSchema }), login);
// Public on purpose: clearing the cookie must work even when the token has expired.
authRouter.post('/logout', logout);
authRouter.get('/me', requireAuth, me);
