import { http } from './http';
import type { User } from '@/types/auth';

interface UserResponse {
  data: { user: User };
}

export async function login(email: string, password: string): Promise<User> {
  const res = await http.post<UserResponse>('/auth/login', { email, password });
  return res.data.data.user;
}

export async function logout(): Promise<void> {
  await http.post('/auth/logout');
}

export async function fetchMe(): Promise<User> {
  const res = await http.get<UserResponse>('/auth/me');
  return res.data.data.user;
}
