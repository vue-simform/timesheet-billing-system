// Stable visual identity for people and projects: the same id always gets the same colour,
// so a project is recognisable across the grid, the review panel and (later) reports.

const PALETTE = ['#2f5bd3', '#0e9384', '#c4320a', '#7a5af8', '#dd2590', '#ca8504', '#15b79e', '#4e5ba6'];

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function colorFor(id: string): string {
  return PALETTE[hash(id) % PALETTE.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
  return (first + last).toUpperCase();
}
