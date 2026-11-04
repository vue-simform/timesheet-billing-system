import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env';

export interface AuthUser {
  id: string;
  role: Role;
}

const ISSUER = 'timesheet-api';
const AUDIENCE = 'timesheet-web';

const payloadSchema = z.object({ sub: z.uuid(), role: z.enum(Role) });

export function signToken(user: AuthUser): string {
  return jwt.sign({ role: user.role }, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: user.id,
    expiresIn: env.JWT_TTL_MINUTES * 60,
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

// Returns null for any invalid token (bad signature, expired, wrong alg/issuer/audience, bad payload).
export function verifyToken(token: string): AuthUser | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    const parsed = payloadSchema.safeParse(decoded);
    return parsed.success ? { id: parsed.data.sub, role: parsed.data.role } : null;
  } catch {
    return null;
  }
}
