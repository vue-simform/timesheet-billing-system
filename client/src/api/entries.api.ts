import { http } from './http';
import type { Entry, EntryInput, SaveResult } from '@/types/entries';

export async function fetchEntries(from: string, to: string, signal?: AbortSignal): Promise<Entry[]> {
  const res = await http.get<{ data: { entries: Entry[] } }>('/entries', { params: { from, to }, signal });
  return res.data.data.entries;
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
