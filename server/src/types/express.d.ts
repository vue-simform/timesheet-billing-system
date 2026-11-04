import type { AuthUser } from '../utils/jwt';

declare global {
  namespace Express {
    interface Request {
      // Set by requireAuth from the verified JWT cookie; the only trusted source of identity.
      user?: AuthUser;
    }
  }
}

export {};
