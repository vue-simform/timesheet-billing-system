import { http } from './http';
import type { Project } from '@/types/entries';

export async function fetchProjects(): Promise<Project[]> {
  const res = await http.get<{ data: { projects: Project[] } }>('/projects');
  return res.data.data.projects;
}
