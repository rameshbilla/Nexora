const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const numFmt = new Intl.NumberFormat('en-IN');

export const fmt = {
  date: (iso: string | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : '—'),
  time: (iso: string | null | undefined) => (iso ? timeFmt.format(new Date(iso)) : '—'),
  day: (iso: string | null | undefined) => (iso ? dayFmt.format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)) : ''),
  num: (n: number | null | undefined) => (n == null ? '—' : numFmt.format(n)),
  bytes: (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} kB`),
  label: (s: string | null | undefined) => (s ? s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '—'),
};

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'Never';
  const t = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).getTime();
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return iso.length === 10 ? 'Today' : `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86_400);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return dateFmt.format(new Date(t));
}

/** yyyy-mm-dd in local time. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function daysAgo(n: number, from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() - n);
  return isoDay(d);
}

/** Lists the keys whose values differ between two audit snapshots. */
export function diffKeys(before: Record<string, unknown> | null, after: Record<string, unknown> | null): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((k) => k !== 'updated_at' && JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])).sort();
}

export const STATUS_TONE: Record<string, string> = {
  active: 'ok', published: 'ok', resolved: 'ok', completed: 'ok', sent: 'ok', succeeded: 'ok',
  open: 'info', in_progress: 'info', invited: 'info', approved: 'info', draft: 'muted',
  waiting_user: 'warn', pending: 'warn', deactivated: 'warn', partial: 'warn', maintenance: 'warn', high: 'warn',
  blocked: 'danger', disabled: 'danger', rejected: 'danger', failed: 'danger', urgent: 'danger',
  closed: 'muted', cancelled: 'muted', archived: 'muted', skipped: 'muted', low: 'muted', normal: 'muted',
};
