import bcrypt from 'bcrypt';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { HttpError } from '../utils/HttpError';
import { signToken } from '../utils/jwt';

export const BCRYPT_COST = 12;

// Everything the client may see about a user. passwordHash is never part of it.
export const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  timezone: true,
  managerId: true,
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

// Compared against when the email doesn't exist, so response time doesn't reveal valid emails.
let dummyHash: Promise<string> | undefined;
function getDummyHash() {
  dummyHash ??= bcrypt.hash('timing-equaliser-not-a-real-password', BCRYPT_COST);
  return dummyHash;
}

const INVALID_LOGIN = 'Invalid email or password';

export async function login(email: string, password: string): Promise<{ user: PublicUser; token: string }> {
  const found = await prisma.user.findUnique({
    where: { email },
    select: { ...publicUserSelect, passwordHash: true },
  });

  const passwordOk = await bcrypt.compare(password, found?.passwordHash ?? (await getDummyHash()));
  if (!found || !passwordOk) throw HttpError.unauthorized(INVALID_LOGIN);

  const { passwordHash: _hash, ...user } = found;
  return { user, token: signToken({ id: user.id, role: user.role }) };
}

// A valid token for a user that no longer exists is treated as logged out.
export async function getCurrentUser(userId: string): Promise<PublicUser> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: publicUserSelect });
  if (!user) throw HttpError.unauthorized();
  return user;
}
