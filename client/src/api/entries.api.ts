import { http } from './http';
import type { Entry, EntryInput, SaveResult } from '@/types/entries';

export interface EntryList {
  entries: Entry[];
  lockedMonths: string[];
}

// My entries in the range, plus the months (YYYY-MM) in it that Finance has locked.
export async function fetchEntries(from: string, to: string, signal?: AbortSignal): Promise<EntryList> {
  const res = await http.get<{ data: EntryList }>('/entries', { params: { from, to }, signal });
  return res.data.data;
}

export async function createEntry(input: EntryInput): Promise<SaveResult> {
  const res = await http.post<{ data: SaveResult }>('/entries', input);
  return res.data.data;
}

export async function updateEntry(id: string, input: Partial<EntryInput>): Promise<SaveResult> {
  const res = await http.patch<{ data: SaveResult }>(`/entries/${encodeURIComponent(id)}`, input);
  return res.data.data;
}

export async function deleteEntry(id: string): Promise<void> {
  await http.delete(`/entries/${encodeURIComponent(id)}`);
}
