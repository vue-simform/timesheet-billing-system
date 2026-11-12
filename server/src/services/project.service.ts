import { Role, type Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import type { AuthUser } from '../utils/jwt';

/**
 * Which projects a user may see/log to:
 *  - contributor: projects managed by their own manager (decision B in the README)
 *  - manager: projects they manage
 *  - finance: all projects
 */
export function projectScope(user: AuthUser): Prisma.ProjectWhereInput {
  switch (user.role) {
    case Role.CONTRIBUTOR:
      return { manager: { reports: { some: { id: user.id } } } };
    case Role.MANAGER:
      return { managerId: user.id };
    case Role.FINANCE:
      return {};
  }
}

export async function listProjects(user: AuthUser) {
  return prisma.project.findMany({
    where: projectScope(user),
    select: {
      id: true,
      name: true,
      timezone: true,
      tasks: { select: { id: true, name: true }, orderBy: { name: 'asc' } },
    },
    orderBy: { name: 'asc' },
  });
}
