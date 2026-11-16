export interface Task {
  id: string;
  name: string;
}

export interface Project {
  id: string;
  name: string;
  timezone: string;
  tasks: Task[];
}

export interface Entry {
  id: string;
  projectId: string;
  taskId: string;
  workDate: string; // YYYY-MM-DD in the project's timezone
  hours: number;
  billable: boolean;
  note: string | null;
  submissionId: string | null;
  updatedAt: string;
}

export interface EntryWarning {
  code: 'DAY_OVER_12H' | 'WEEK_OVER_60H';
  message: string;
  date: string;
  totalHours: number;
}

export interface EntryInput {
  projectId: string;
  taskId: string;
  workDate: string;
  hours: number;
  billable: boolean;
  note: string | null;
}

export interface SaveResult {
  entry: Entry;
  warnings: EntryWarning[];
}
