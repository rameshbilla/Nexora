/**
 * DEVELOPMENT-ONLY stand-in for the Admin Console tables the app uses: public configuration,
 * device heartbeat, the user's Home layout, support tickets and support-access grants.
 */
import { DataError, FilterValue } from '../data-gateway';

const TABLES = ['support_tickets', 'support_ticket_events', 'support_access_grants', 'user_dashboard_prefs'] as const;
const RPCS = ['get_app_config', 'app_heartbeat', 'save_dashboard_prefs', 'app_releases_since'] as const;

type Rec = Record<string, unknown>;

const FEATURES: Array<[string, string, string]> = [
  ['money', 'Daily Money Manager', '/money'],
  ['chits', 'Chit Fund Manager', '/chits'],
  ['lending', 'Lending & Borrowing Manager', '/lending'],
  ['bank_interest', 'Bank Interest Tracker', '/bank-interest'],
  ['calendar', 'Calendar & Events', '/events'],
  ['notes', 'Smart Notes', '/notes'],
  ['messages', 'SMS & Email Inbox', '/messages'],
  ['bills', 'Bills', '/finance/bills'],
  ['policies', 'Insurance & Loans', '/finance/policies'],
  ['trips', 'Trip Expenses', '/trips'],
  ['warranties', 'Warranties', '/warranties'],
  ['vault', 'Personal Vault', '/vault'],
  ['documents', 'Documents', '/documents'],
  ['passwords', 'Password Vault', '/settings/passwords'],
  ['assistant', 'AI Assistant', '/assistant'],
  ['reports', 'Reports & Net Worth', '/finance/report'],
];

export class MockAppSupport {
  private readonly db: Record<(typeof TABLES)[number], Rec[]> = {
    support_tickets: [],
    support_ticket_events: [],
    support_access_grants: [],
    user_dashboard_prefs: [],
  };
  private nextTicket = 1001;
  private nextEvent = 1;

  constructor(private readonly userId: string) {
    // One sample conversation so the screens have something to show.
    const t = this.insert('support_tickets', { subject: 'Bank SMS not imported', description: 'An HDFC alert from yesterday is missing.', category: 'sync' });
    t['created_at'] = t['updated_at'] = new Date(Date.now() - 2 * 86_400_000).toISOString();
    t['status'] = 'waiting_user';
    this.db.support_ticket_events.push(
      { id: this.nextEvent++, ticket_id: t['id'], at: new Date(Date.now() - 86_400_000).toISOString(), author_type: 'admin', kind: 'comment', body: 'Thanks! Could you share the sender name shown for that SMS (for example HDFCBK)?', from_value: null, to_value: null },
      { id: this.nextEvent++, ticket_id: t['id'], at: new Date(Date.now() - 86_000_000).toISOString(), author_type: 'admin', kind: 'status', body: '', from_value: 'open', to_value: 'waiting_user' },
    );
  }

  handlesTable(t: string): boolean {
    return (TABLES as readonly string[]).includes(t);
  }

  handlesRpc(fn: string): boolean {
    return (RPCS as readonly string[]).includes(fn);
  }

  select<T>(table: string, eq: Record<string, FilterValue>, orderBy?: string, ascending = false, limit?: number): T[] {
    let rows = [...this.db[table as (typeof TABLES)[number]]];
    for (const [k, v] of Object.entries(eq)) rows = rows.filter((r) => r[k] === v);
    if (orderBy) rows.sort((a, b) => String(a[orderBy] ?? '').localeCompare(String(b[orderBy] ?? '')) * (ascending ? 1 : -1));
    return (limit ? rows.slice(0, limit) : rows).map((r) => ({ ...r })) as T[];
  }

  insert<T = Rec>(table: string, row: Rec): T {
    const now = new Date().toISOString();
    let rec: Rec;
    switch (table) {
      case 'support_tickets':
        rec = { ...row, id: crypto.randomUUID(), number: this.nextTicket++, user_id: this.userId, status: 'open', priority: 'normal', resolution: '', created_at: now, updated_at: now };
        break;
      case 'support_ticket_events': {
        const t = this.db.support_tickets.find((x) => x['id'] === row['ticket_id']);
        if (!t || t['status'] === 'closed') throw new DataError('This request is closed.', 'unauthorized');
        rec = { id: this.nextEvent++, at: now, ticket_id: row['ticket_id'], body: row['body'], author_type: 'user', kind: 'comment', internal: false, from_value: null, to_value: null };
        break;
      }
      case 'support_access_grants': {
        const exp = Date.parse(String(row['expires_at']));
        if (!(exp > Date.now()) || exp > Date.now() + 7 * 86_400_000) throw new DataError('Some details are not valid. Check the form and try again.', 'validation');
        rec = { id: crypto.randomUUID(), user_id: this.userId, scope: 'diagnostics', granted_at: now, expires_at: row['expires_at'], revoked_at: null };
        break;
      }
      default:
        throw new DataError('Unknown table.', 'not_found');
    }
    this.db[table as (typeof TABLES)[number]].push(rec);
    return { ...rec } as T;
  }

  update<T>(table: string, id: string, patch: Rec): T {
    if (table !== 'support_access_grants') throw new DataError('The server refused this change (permission denied, error 42501). Please contact support.', 'unauthorized');
    const r = this.db.support_access_grants.find((x) => x['id'] === id);
    if (!r) throw new DataError('That item no longer exists.', 'not_found');
    if ('revoked_at' in patch) r['revoked_at'] = patch['revoked_at'];
    return { ...r } as T;
  }

  rpc<T>(fn: string, a: Rec): T {
    switch (fn) {
      case 'get_app_config':
        return {
          generated_at: new Date().toISOString(),
          features: FEATURES.map(([key, name, route], i) => ({ key, name, route, enabled: true, plans: ['free', 'premium'], maintenance: false, maintenance_message: '', min_app_version: '0.0.0', sort_order: (i + 1) * 10 })),
          settings: { maintenance_mode: { enabled: false, message: '' }, min_app_version: '0.1.0', latest_app_version: '0.1.0', update_message: 'A new version of Nexora is available.', support_email: 'support@nexora.app' },
          categories: [],
          content: [],
        } as T;
      case 'app_heartbeat':
        return null as T;
      case 'app_releases_since':
        // Development only: two published versions, like the release script keeps.
        return ['0.3.5', '0.3.4'].map((version, i) => ({
          version,
          notes: '- Smart Links',
          apk_url: `https://example.invalid/app-releases/nexora-${version}.apk`,
          mandatory: false,
          released_at: new Date(Date.now() - i * 6 * 86_400_000).toISOString(),
        })) as T;
      case 'save_dashboard_prefs': {
        const row = { user_id: this.userId, hidden: a['p_hidden'] ?? [], item_order: a['p_order'] ?? [], updated_at: new Date().toISOString() };
        this.db.user_dashboard_prefs = [row];
        return null as T;
      }
      default:
        throw new DataError('Unknown function.', 'not_found');
    }
  }
}
