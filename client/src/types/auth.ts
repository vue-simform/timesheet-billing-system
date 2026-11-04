export type Role = 'CONTRIBUTOR' | 'MANAGER' | 'FINANCE';

// Mirrors the server's publicUserSelect. There is deliberately no token here: it lives in an httpOnly cookie.
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  timezone: string;
  managerId: string | null;
}

export const ROLE_LABELS: Record<Role, string> = {
  CONTRIBUTOR: 'Contributor',
  MANAGER: 'Manager',
  FINANCE: 'Finance',
};
