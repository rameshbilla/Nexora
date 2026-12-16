import { PAYMENT_METHODS, PaymentMethod, SettlementStatus, TRIP_CATEGORIES, TripCategory, TripStatus } from '../../../shared/models/trips';

export const STATUS_LABEL: Record<TripStatus, string> = { upcoming: 'Upcoming', ongoing: 'Ongoing', completed: 'Completed', archived: 'Archived' };

export const SETTLEMENT_LABEL: Record<SettlementStatus, string> = { pending: 'Waiting for confirmation', completed: 'Completed', disputed: 'Disputed', cancelled: 'Cancelled' };

const dShort = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const dLong = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const dTime = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dDay = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

const parseDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);

export function dateRange(start: string, end: string): string {
  const a = parseDay(start);
  const b = parseDay(end);
  if (start === end) return dLong.format(a);
  return a.getFullYear() === b.getFullYear() ? `${dShort.format(a)} – ${dLong.format(b)}` : `${dLong.format(a)} – ${dLong.format(b)}`;
}

export const dateTime = (iso: string) => dTime.format(new Date(iso));
export const dayLabel = (iso: string) => dDay.format(new Date(iso));
export const longDay = (iso: string) => dLong.format(new Date(iso));

export function category(c: TripCategory) {
  return TRIP_CATEGORIES.find((x) => x.value === c) ?? TRIP_CATEGORIES[TRIP_CATEGORIES.length - 1];
}

export function methodLabel(m: PaymentMethod): string {
  return PAYMENT_METHODS.find((x) => x.value === m)?.label ?? m;
}

/** ISO timestamp → value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string | Date = new Date()): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Keeps the picked day of a local date-time value and uses the current time (records take the time they are saved). */
export function stampNow(v: string): string {
  return v ? `${v.slice(0, 10)}T${toLocalInput().slice(11)}` : v;
}

/** <input type="datetime-local"> value → ISO timestamp, or null when empty/invalid. */
export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Minor units → plain editable string ("1234.50" → "1234.5"). */
export function toInput(minor: number | null | undefined, decimals = 2): string {
  if (minor === null || minor === undefined) return '';
  return String(minor / 10 ** decimals);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

/** Sentence for an activity log entry. */
export function activityText(action: string, actor: string, summary: string, amount: string | null): string {
  const a = actor || 'Someone';
  const s = summary ? ` ${summary}` : '';
  const amt = amount ? ` of ${amount}` : '';
  switch (action) {
    case 'trip_created': return `${a} created the trip`;
    case 'trip_updated': return `${a} updated trip details`;
    case 'trip_archived': return `${a} archived the trip`;
    case 'trip_restored': return `${a} restored the trip`;
    case 'trip_deleted': return `${a} deleted the trip`;
    case 'member_added': return `${a} added${s} to the trip`;
    case 'member_invited': return `${a} invited${s}`;
    case 'member_joined': return `${a} joined the trip`;
    case 'member_updated': return `${a} updated${s}'s details`;
    case 'member_removed': return `${a} removed${s}`;
    case 'expense_added': return `${a} added${s}${amt}`;
    case 'expense_updated': return `${a} updated${s}${amt}`;
    case 'expense_deleted': return `${a} deleted${s}${amt}`;
    case 'settlement_recorded': return `${a} recorded a settlement${amt}`;
    case 'settlement_reversed': return `${a} reversed a settlement${amt}`;
    case 'settlement_completed': return `${a} confirmed a settlement${amt}`;
    case 'settlement_disputed': return `${a} disputed a settlement${amt}`;
    case 'settlement_cancelled': return `${a} cancelled a settlement${amt}`;
    case 'settlement_pending': return `${a} reopened a settlement${amt}`;
    default: return `${a}: ${action.replace(/_/g, ' ')}${s}`;
  }
}
