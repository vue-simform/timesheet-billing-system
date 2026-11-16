import { http } from './http';
import type { ReviewStatus, SubmissionDetail, TeamSubmission, WeekSubmission } from '@/types/submissions';

type One = { data: { submission: WeekSubmission } };

// Contributor
export async function fetchMyWeek(weekStart: string, signal?: AbortSignal): Promise<WeekSubmission> {
  const res = await http.get<One>('/submissions/week', { params: { weekStart }, signal });
  return res.data.data.submission;
}

export async function submitWeek(weekStart: string): Promise<WeekSubmission> {
  const res = await http.post<One>('/submissions', { weekStart });
  return res.data.data.submission;
}

// Manager
export async function fetchTeamSubmissions(status: ReviewStatus, signal?: AbortSignal): Promise<TeamSubmission[]> {
  const res = await http.get<{ data: { submissions: TeamSubmission[] } }>('/submissions', { params: { status }, signal });
  return res.data.data.submissions;
}

export async function fetchSubmission(id: string, signal?: AbortSignal): Promise<SubmissionDetail> {
  const res = await http.get<{ data: SubmissionDetail }>(`/submissions/${encodeURIComponent(id)}`, { signal });
  return res.data.data;
}

export async function approveSubmission(id: string): Promise<WeekSubmission> {
  const res = await http.post<One>(`/submissions/${encodeURIComponent(id)}/approve`);
  return res.data.data.submission;
}

export async function rejectSubmission(id: string, reason: string): Promise<WeekSubmission> {
  const res = await http.post<One>(`/submissions/${encodeURIComponent(id)}/reject`, { reason });
  return res.data.data.submission;
}
