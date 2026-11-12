import { defineStore } from 'pinia';
import { ref } from 'vue';
import { fetchProjects } from '@/api/projects.api';
import type { Project, Task } from '@/types/entries';

// Projects and tasks barely change during a session, so load once and reuse.
export const useProjectsStore = defineStore('projects', () => {
  const projects = ref<Project[]>([]);
  let loading: Promise<void> | null = null;

  function ensureLoaded(): Promise<void> {
    loading ??= fetchProjects()
      .then((list) => {
        projects.value = list;
      })
      .catch((err: unknown) => {
        loading = null; // allow a retry
        throw err;
      });
    return loading;
  }

  function project(id: string): Project | undefined {
    return projects.value.find((p) => p.id === id);
  }

  function task(projectId: string, taskId: string): Task | undefined {
    return project(projectId)?.tasks.find((t) => t.id === taskId);
  }

  function reset() {
    projects.value = [];
    loading = null;
  }

  return { projects, ensureLoaded, project, task, reset };
});
