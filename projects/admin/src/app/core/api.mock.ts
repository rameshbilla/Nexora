/**
 * DEVELOPMENT ONLY. In-memory stand-in for the admin-api Edge Function with synthetic data, so
 * the console runs with `npm run admin:start` and no backend. It applies the same role matrix as
 * the server. Production builds never include this file (see api-provider.prod.ts).
 *
 * Sign in as super@nexora.test, admin@nexora.test, support@nexora.test or content@nexora.test,
 * any password, and code 123456. The shortcut `admin` / `admin123` also opens the Super Admin.
 * None of this exists on the real server, where admins sign in with their own email, a strong
 * password and an authenticator code.
 */
import { Injectable } from '@angular/core';
import { AdminApi, ApiError } from './api';
import { AdminAccount, AuditRow, Broadcast, ContentItem, DefaultCategory, DeletionRequest, Feature, Setting, Template, Ticket, TicketEvent, UserRow } from './models';
import { ADMIN_ROLES, AdminRole, can, PERMISSIONS, Permission, permissionsFor, ROLE_LABELS, ROLE_PERMISSIONS } from './permissions';

type Data = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const DAY = 86_400_000;
const now = Date.now();
const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
const dayIso = (daysBack: number) => iso(daysBack * DAY).slice(0, 10);
let rnd = 7;
const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
const uid = () => crypto.randomUUID();

const FIRST = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Ananya', 'Vikram', 'Isha', 'Arjun', 'Kavya', 'Neel', 'Sana', 'Dev', 'Priya', 'Ishan', 'Tara'];
const LAST = ['Rao', 'Iyer', 'Reddy', 'Nair', 'Patel', 'Gupta', 'Menon', 'Shah', 'Das', 'Pillai'];
const MODELS = ['Pixel 8', 'Galaxy A54', 'Redmi Note 13', 'OnePlus Nord 3', 'Galaxy S23', 'Moto G84', 'realme 11'];
const VERSIONS = ['0.1.0', '0.1.0', '0.1.0', '0.0.9', '0.0.8'];

const users: (UserRow & { devices: { platform: string; os_version: string; device_model: string; app_version: string; first_seen_at: string; last_seen_at: string }[] })[] = Array.from({ length: 64 }, (_, i) => {
  const name = `${pick(FIRST)} ${pick(LAST)}`;
  const created = Math.floor(rand() * 120) * DAY + Math.floor(rand() * DAY);
  const active = rand() < 0.7 ? Math.floor(rand() * Math.min(40, created / DAY)) : null;
  const method = rand() < 0.35 ? 'phone' : rand() < 0.2 ? 'google' : 'email';
  return {
    id: uid(),
    email: method === 'phone' ? '' : `${name.toLowerCase().replace(' ', '.')}${i}@example.test`,
    phone: method === 'phone' ? `9198${String(10000000 + Math.floor(rand() * 89999999))}` : null,
    full_name: name,
    plan: rand() < 0.18 ? 'premium' : 'free',
    created_at: iso(created),
    last_sign_in_at: active === null ? null : iso(active * DAY),
    verified: rand() < 0.9,
    method: method as UserRow['method'],
    status: i === 3 ? 'blocked' : i === 9 ? 'deactivated' : 'active',
    last_active: active === null ? null : dayIso(active),
    app_version: pick(VERSIONS),
    devices: [{ platform: 'android', os_version: `Android ${pick([12, 13, 14, 15])}`, device_model: pick(MODELS), app_version: pick(VERSIONS), first_seen_at: iso(created), last_seen_at: iso((active ?? 60) * DAY) }],
  };
});

const admins: AdminAccount[] = (['super', 'admin', 'support', 'content'] as const).map((p, i) => ({
  id: uid(),
  email: `${p}@nexora.test`,
  full_name: ['Sam Super', 'Alex Admin', 'Riya Support', 'Chris Content'][i],
  role: ADMIN_ROLES[i],
  status: 'active',
  two_factor: true,
  last_login_at: iso(i * 3600_000),
  last_login_ip: '203.0.113.' + (10 + i),
  locked_until: null,
  password_changed_at: iso(20 * DAY),
  created_at: iso(90 * DAY),
}));

const features: Feature[] = [
  ['money', 'Daily Money Manager'], ['chits', 'Chit Fund Manager'], ['lending', 'Lending & Borrowing Manager'], ['bank_interest', 'Bank Interest Tracker'],
  ['calendar', 'Calendar & Events'], ['notes', 'Smart Notes'], ['messages', 'SMS & Email Inbox'], ['bills', 'Bills'], ['policies', 'Insurance & Loans'],
  ['trips', 'Trip Expenses'], ['warranties', 'Warranties'], ['vault', 'Personal Vault'], ['documents', 'Documents'], ['passwords', 'Password Vault'],
  ['assistant', 'AI Assistant'], ['reports', 'Reports & Net Worth'],
].map(([key, name], i) => ({
  key, name, description: '', route: `/${key}`, enabled: true, plans: key === 'assistant' ? ['premium'] : ['free', 'premium'],
  maintenance: false, maintenance_message: '', min_app_version: '0.0.0', sort_order: (i + 1) * 10, updated_at: iso(10 * DAY),
}));

const CATS: [DefaultCategory['domain'], string, string][] = [
  ['income', 'Salary', 'cash-outline'], ['income', 'Interest income', 'trending-up-outline'], ['income', 'Refunds', 'return-down-back-outline'],
  ['expense', 'Groceries', 'basket-outline'], ['expense', 'Food & Dining', 'restaurant-outline'], ['expense', 'Rent', 'home-outline'], ['expense', 'Utilities', 'flash-outline'],
  ['chit', 'Monthly chit', 'people-outline'], ['chit', 'Auction chit', 'hammer-outline'],
  ['lending', 'Family', 'people-outline'], ['lending', 'Friend', 'happy-outline'], ['borrowing', 'Gold loan', 'diamond-outline'],
  ['bank_account', 'Savings account', 'wallet-outline'], ['bank_account', 'Fixed deposit', 'lock-closed-outline'],
  ['calendar_event', 'Birthday', 'gift-outline'], ['calendar_event', 'Festival', 'sparkles-outline'],
];
const categories: DefaultCategory[] = CATS.map(([domain, name, icon], i) => ({
  id: uid(), domain, key: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), name, icon, color: pick(['violet', 'green', 'blue', 'amber', 'teal']), sort_order: (i % 5) * 10 + 10, active: true, updated_at: iso(5 * DAY),
}));

const content: ContentItem[] = [
  { id: uid(), kind: 'faq', slug: 'how-do-i-add-a-chit', title: 'How do I add a chit fund?', body: 'Open Chits and tap “Add chit”…', status: 'published', plans: ['free', 'premium'], sort_order: 10, published_at: iso(9 * DAY), updated_at: iso(9 * DAY) },
  { id: uid(), kind: 'help_article', slug: 'sms-permissions', title: 'Why Nexora asks for SMS access', body: 'Nexora reads bank alerts on your phone…', status: 'draft', plans: ['free', 'premium'], sort_order: 20, published_at: null, updated_at: iso(2 * DAY) },
];

const templates: Template[] = [
  { id: uid(), name: 'App update available', kind: 'app_update', title: 'A new version of Nexora is ready', body: 'Update from the Play Store for the latest fixes.', link: null },
  { id: uid(), name: 'Planned maintenance', kind: 'maintenance', title: 'Short maintenance tonight', body: 'Sync may pause between 1 and 2 AM.', link: null },
];

const broadcasts: Broadcast[] = [
  { id: uid(), kind: 'feature', title: 'Chit dues now appear in your calendar', body: 'See every instalment date at a glance.', link: '/events', audience: { type: 'all' }, recipients: 61, pushes: 0, push_status: 'skipped', opened: 23, created_by_email: 'admin@nexora.test', created_at: iso(3 * DAY) },
];

const settings: Setting[] = [
  ['maintenance_mode', { enabled: false, message: '' }, 'Whole-app maintenance banner', true],
  ['min_app_version', '0.1.0', 'Oldest app version allowed to sign in', true],
  ['latest_app_version', '0.1.0', 'Newest released app version', true],
  ['update_message', 'A new version of Nexora is available.', 'Text shown with the update prompt', true],
  ['support_email', 'support@nexora.app', 'Support contact shown in the app', true],
  ['admin_session_idle_minutes', 30, 'Admin console: sign out after this many idle minutes (5–120)', false],
  ['admin_session_max_hours', 12, 'Admin console: absolute session length in hours (1–24)', false],
  ['support_access_max_days', 7, 'Longest support-access grant a user can give (1–7 days)', false],
].map(([key, value, description, is_public]) => ({ key: key as string, value, description: description as string, is_public: is_public as boolean, updated_at: iso(30 * DAY) }));

const SUBJECTS = ['Bank SMS not detected', 'Cannot verify mobile number', 'Chit instalment shows wrong date', 'How do I export my data?', 'App crashes on calendar', 'Please delete my account'];
const tickets: Ticket[] = Array.from({ length: 14 }, (_, i) => {
  const u = users[i * 3];
  const status = pick(['open', 'open', 'in_progress', 'waiting_user', 'resolved', 'closed'] as const);
  return {
    id: uid(), number: 1001 + i, subject: pick(SUBJECTS), description: 'Details from the user…', category: pick(['sync', 'login', 'bug', 'account', 'data_privacy']),
    priority: pick(['low', 'normal', 'normal', 'high', 'urgent'] as const), status, source: 'app', assigned_to: rand() < 0.5 ? admins[2].id : null,
    resolution: status === 'resolved' || status === 'closed' ? 'Guided the user through re-granting SMS access.' : '', user_id: u.id, contact_email: null,
    created_at: iso(i * 0.7 * DAY), updated_at: iso(i * 0.5 * DAY), resolved_at: status === 'resolved' ? iso(i * 0.3 * DAY) : null,
    user: { id: u.id, full_name: u.full_name, email: u.email, phone: u.phone, plan: u.plan },
  };
});
const ticketEvents: (TicketEvent & { ticket_id: string })[] = tickets.map((t, i) => ({ id: i + 1, ticket_id: t.id, at: t.created_at, author_type: 'user', author_admin_id: null, kind: 'created', body: t.description ?? '', internal: false, from_value: null, to_value: null }));

const deletions: DeletionRequest[] = [
  { id: uid(), user_id: users[5].id, contact_masked: 'ro***@e***', source: 'app', reason: 'No longer using the app', status: 'pending', requested_at: iso(DAY), decided_at: null, decision_note: '', completed_at: null, user: { full_name: users[5].full_name, email: users[5].email } },
  { id: uid(), user_id: null, contact_masked: 'pr***@e***', source: 'web', reason: '', status: 'completed', requested_at: iso(20 * DAY), decided_at: iso(19 * DAY), decision_note: 'Verified by email', completed_at: iso(19 * DAY), user: null },
];

const grants = new Map<string, string>([[users[0].id, iso(-3 * DAY)]]); // user id → expires_at
const audit: AuditRow[] = [];
const sessions = new Map<string, AdminAccount>();
const challenges = new Map<string, AdminAccount>();

function record(actor: AdminAccount | null, action: string, f: Partial<AuditRow> = {}): void {
  const seq = audit.length + 1;
  audit.unshift({ id: seq, seq, at: new Date().toISOString(), admin_id: actor?.id ?? null, admin_email: actor?.email ?? null, admin_role: actor?.role ?? null, action, entity_type: null, entity_id: null, before: null, after: null, metadata: {}, ip: '127.0.0.1', user_agent: navigator.userAgent.slice(0, 80), hash: Math.random().toString(16).slice(2).padEnd(64, '0'), ...f });
}
record(admins[0], 'auth.login', { entity_type: 'admin_accounts', entity_id: admins[0].id });
record(admins[1], 'feature.update', { entity_type: 'app_features', entity_id: 'assistant', before: { plans: ['free', 'premium'] }, after: { plans: ['premium'] } });
record(admins[1], 'notification.publish', { entity_type: 'admin_broadcasts', entity_id: broadcasts[0].id, after: { title: broadcasts[0].title, recipients: 61 } });

const fail = (status: number, code: string, message: string) => new ApiError(status, code, message);

const ACCESS: Record<string, 'public' | 'session' | Permission> = {
  'auth.login': 'public', 'auth.verify': 'public', 'auth.setup_info': 'public', 'auth.setup_complete': 'public',
  'auth.me': 'session', 'auth.logout': 'session', 'auth.sessions': 'session', 'auth.revoke_session': 'session', 'auth.change_password': 'session', 'admins.directory': 'session',
  'dashboard.get': 'dashboard.view', 'health.get': 'dashboard.view', 'analytics.get': 'analytics.view',
  'users.list': 'users.view', 'users.get': 'users.view', 'users.login_history': 'users.login_history', 'users.set_status': 'users.manage', 'users.set_plan': 'users.manage',
  'deletion.list': 'deletion.view', 'deletion.create': 'users.delete', 'deletion.decide': 'users.delete', 'deletion.execute': 'users.delete',
  'admins.list': 'admins.manage', 'admins.invite': 'admins.manage', 'admins.update': 'admins.manage', 'admins.reset_access': 'admins.manage', 'admins.revoke_sessions': 'admins.manage', 'admins.unlock': 'admins.manage',
  'roles.matrix': 'roles.view',
  'features.list': 'features.view', 'features.update': 'features.manage',
  'categories.list': 'categories.manage', 'categories.create': 'categories.manage', 'categories.update': 'categories.manage',
  'content.list': 'content.manage', 'content.create': 'content.manage', 'content.update': 'content.manage', 'content.delete': 'content.manage',
  'templates.list': 'notifications.view', 'templates.create': 'notifications.templates', 'templates.update': 'notifications.templates', 'templates.delete': 'notifications.templates',
  'notifications.preview': 'notifications.send', 'notifications.send': 'notifications.send', 'notifications.history': 'notifications.view',
  'support.list': 'support.view', 'support.get': 'support.view', 'support.create': 'support.manage', 'support.update': 'support.manage', 'support.comment': 'support.manage',
  'audit.search': 'audit.view', 'audit.verify': 'audit.view',
  'settings.list': 'settings.view', 'settings.update': 'settings.manage',
};

function series(days: number, base: number, spread: number) {
  return Array.from({ length: days }, (_, i) => ({ day: dayIso(days - 1 - i), count: Math.max(0, Math.round(base + Math.sin(i / 3) * spread + rand() * spread)) }));
}

function countBy<T>(items: T[], key: (t: T) => string) {
  const m = new Map<string, number>();
  for (const it of items) m.set(key(it), (m.get(key(it)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function audienceIds(a: Data): string[] {
  const elig = users.filter((u) => u.status === 'active');
  const lastDays = (u: UserRow) => (u.last_active ? (now - new Date(u.last_active).getTime()) / DAY : Infinity);
  switch (a['type']) {
    case 'all': return elig.map((u) => u.id);
    case 'plan': return elig.filter((u) => a['plans'].includes(u.plan)).map((u) => u.id);
    case 'users': return elig.filter((u) => a['identifiers'].some((x: string) => [u.id, u.email, u.phone].includes(x.toLowerCase()))).map((u) => u.id);
    case 'inactive': return elig.filter((u) => lastDays(u) > a['days']).map((u) => u.id);
    case 'active': return elig.filter((u) => lastDays(u) <= a['days']).map((u) => u.id);
    case 'new': return elig.filter((u) => (now - new Date(u.created_at).getTime()) / DAY <= a['days']).map((u) => u.id);
    case 'app_version_below': return elig.filter((u) => (u.app_version ?? '0') < a['version']).map((u) => u.id);
    default: return [];
  }
}

@Injectable()
export class MockAdminApi extends AdminApi {
  async call<T>(action: string, data: unknown, token: string | null): Promise<T> {
    await new Promise((r) => setTimeout(r, 120 + rand() * 180));
    const d = (data ?? {}) as Data;
    const access = ACCESS[action];
    if (!access) throw fail(404, 'unknown_action', 'Unknown action.');
    let me: AdminAccount | null = null;
    if (access !== 'public') {
      me = (token && sessions.get(token)) || null;
      if (!me) throw fail(401, 'unauthorized', 'Please sign in to the admin console again.');
      if (access !== 'session' && !can(me.role, access)) {
        record(me, 'auth.forbidden', { metadata: { action } });
        throw fail(403, 'forbidden', 'Your role does not allow this.');
      }
    }
    return structuredClone(this.run(action, d, me)) as T;
  }

  private run(action: string, d: Data, me: AdminAccount | null): unknown {
    switch (action) {
      case 'auth.login': {
        const id = String(d['email']).trim().toLowerCase();
        // Local test shortcut: admin / admin123 → the sample Super Admin.
        const shortcut = id === 'admin' && d['password'] === 'admin123';
        const a = admins.find((x) => (shortcut ? x.role === 'super_admin' : x.email === id) && x.status === 'active');
        if (!a || !d['password'] || (id === 'admin' && !shortcut)) {
          record(null, 'auth.login_failed', { admin_email: d['email'], metadata: { reason: 'bad_password' } });
          throw fail(401, 'unauthorized', 'Sign-in failed. Check your details, or wait 15 minutes if you tried several times.');
        }
        const challenge = uid() + uid();
        challenges.set(challenge, a);
        return { stage: 'mfa', challenge, expires_at: iso(-5 * 60_000) };
      }
      case 'auth.verify': {
        const a = challenges.get(d['challenge']);
        if (!a) throw fail(401, 'unauthorized', 'Your sign-in expired. Please start again.');
        if (d['code'] !== '123456') throw fail(401, 'bad_code', 'That code is not right. (Development: use 123456.)');
        challenges.delete(d['challenge']);
        const token = uid() + uid();
        sessions.set(token, a);
        a.last_login_at = new Date().toISOString();
        record(a, 'auth.login', { entity_type: 'admin_accounts', entity_id: a.id });
        return { token, expires_at: iso(-12 * 3600_000), idle_minutes: 30, admin: { ...a, permissions: permissionsFor(a.role) } };
      }
      case 'auth.setup_info':
        return { purpose: 'invite', email: 'new.admin@nexora.test', full_name: 'New Admin', role: 'admin', expires_at: iso(-DAY), totp_secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', otpauth_uri: 'otpauth://totp/Nexora%20Admin%3Anew.admin%40nexora.test?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Nexora%20Admin' };
      case 'auth.setup_complete':
        if (d['code'] !== '123456') throw fail(400, 'bad_code', 'That code is not right. (Development: use 123456.)');
        if (String(d['password']).length < 12) throw fail(400, 'weak_password', 'Use at least 12 characters.');
        return { ok: true, email: 'new.admin@nexora.test' };
      case 'auth.me':
        return { admin: { ...me!, permissions: permissionsFor(me!.role) }, session: { id: 's1', expires_at: iso(-3600_000), idle_minutes: 30 } };
      case 'auth.logout':
        for (const [k, v] of sessions) if (v === me) sessions.delete(k);
        record(me, 'auth.logout');
        return { ok: true };
      case 'auth.sessions':
        return [{ id: 's1', created_at: me!.last_login_at, last_seen_at: new Date().toISOString(), expires_at: iso(-11 * 3600_000), ip: '127.0.0.1', user_agent: navigator.userAgent, current: true }];
      case 'auth.revoke_session':
        return { ok: true };
      case 'auth.change_password':
        if (d['code'] !== '123456') throw fail(400, 'bad_code', 'That code is not right.');
        record(me, 'admin.password_changed', { entity_type: 'admin_accounts', entity_id: me!.id });
        return { ok: true };

      case 'dashboard.get': {
        const act30 = users.filter((u) => u.status === 'active' && u.last_active && now - new Date(u.last_active).getTime() < 30 * DAY).length;
        return {
          generated_at: new Date().toISOString(),
          users: {
            total: users.length, active: act30, inactive: users.length - act30, deactivated: users.filter((u) => u.status === 'deactivated').length, blocked: users.filter((u) => u.status === 'blocked').length,
            new_today: users.filter((u) => now - new Date(u.created_at).getTime() < DAY).length, new_7d: users.filter((u) => now - new Date(u.created_at).getTime() < 7 * DAY).length,
            new_30d: users.filter((u) => now - new Date(u.created_at).getTime() < 30 * DAY).length, dau: 14, mau: act30,
          },
          signups: series(30, 1, 1.5), dau_series: series(30, 12, 4),
          app_versions: countBy(users, (u) => u.app_version ?? 'unknown').map(([version, n]) => ({ version, users: n })),
          platforms: [{ platform: 'android', users: users.length }],
          os_versions: countBy(users, (u) => u.devices[0].os_version).map(([os, n]) => ({ os, users: n })),
          device_models: countBy(users, (u) => u.devices[0].device_model).map(([model, n]) => ({ model, users: n })),
          push_devices: 0,
          ...(can(me!.role, 'support.view') ? { support: { open: tickets.filter((t) => t.status === 'open').length, in_progress: tickets.filter((t) => t.status === 'in_progress').length, waiting_user: tickets.filter((t) => t.status === 'waiting_user').length, urgent: tickets.filter((t) => t.priority === 'urgent' && !['resolved', 'closed'].includes(t.status)).length, resolved_7d: 3 } } : {}),
          ...(can(me!.role, 'deletion.view') ? { deletion_requests_pending: deletions.filter((x) => x.status === 'pending').length } : {}),
          health: this.run('health.get', {}, me),
        };
      }
      case 'health.get':
        return {
          checked_at: new Date().toISOString(), database: { ok: true, size_bytes: 48_200_000 }, db_latency_ms: 42,
          jobs: ['nexora-email-sync', 'nexora-notify', 'nexora-otp-purge', 'nexora-retention', 'nexora-admin-retention'].map((name, i) => ({ name, schedule: '*/15 * * * *', active: true, last_status: i === 0 ? 'failed' : 'succeeded', last_run: iso(i * 600_000), last_message: i === 0 ? 'project_url missing from vault' : null })),
          ai_24h: { ok: 132, invalid_output: 3, error: 1 }, mailboxes: { active: 18, needs_reauth: 2 },
          user_auth_failures_24h: 7, admin_login_failures_24h: audit.filter((a) => a.action === 'auth.login_failed').length,
          notifications_24h: 64, pending_deletions: 1, urgent_tickets: 2, config: { push: false, ai: true, encryption_key: true, console_origins: 1 },
        };
      case 'analytics.get': {
        const days = Math.max(1, Math.round((new Date(d['to']).getTime() - new Date(d['from']).getTime()) / DAY) + 1);
        const dau = series(days, 12, 5);
        return {
          from: d['from'], to: d['to'], registrations: series(days, 1, 1.4),
          active: dau.map((x, i) => ({ day: x.day, dau: x.count, wau: x.count * 2 + 6, mau: 38 + Math.round(i / 4) })),
          feature_usage: [['money', 41, 1830], ['calendar', 33, 260], ['chits', 22, 48], ['notes', 21, 190], ['lending', 17, 64], ['bills', 15, 88], ['bank_interest', 9, 21], ['trips', 6, 14], ['assistant', 5, 70]].map(([feature, u, r]) => ({ feature, users: u, records: r })),
          app_versions: countBy(users, (u) => u.app_version ?? 'unknown').map(([version, n]) => ({ version, users: n })),
          platforms: [{ platform: 'android', users: users.length }],
          os_versions: countBy(users, (u) => u.devices[0].os_version).map(([os, n]) => ({ os, users: n })),
          device_models: countBy(users, (u) => u.devices[0].device_model).map(([model, n]) => ({ model, users: n })),
          support: { created: tickets.length, by_day: series(days, 0, 1.2), by_status: Object.fromEntries(countBy(tickets, (t) => t.status)), by_category: Object.fromEntries(countBy(tickets, (t) => t.category)), by_priority: Object.fromEntries(countBy(tickets, (t) => t.priority)), avg_resolution_hours: 19.5 },
          notifications: { broadcasts: broadcasts.length, recipients: broadcasts.reduce((s, b) => s + b.recipients, 0) },
        };
      }

      case 'users.list': {
        const q = String(d['q'] ?? '').toLowerCase();
        let rows = users.filter((u) =>
          (!q || u.full_name.toLowerCase().includes(q) || u.email.includes(q) || (u.phone ?? '').includes(q) || u.id === q) &&
          (!d['status'] || u.status === d['status']) && (!d['plan'] || u.plan === d['plan']) && (!d['method'] || u.method === d['method']) &&
          (!d['verified'] || String(u.verified) === d['verified']) &&
          (!d['activity'] || (d['activity'] === 'active') === !!(u.last_active && now - new Date(u.last_active).getTime() < 30 * DAY)));
        const sort = d['sort'] ?? 'newest';
        rows = [...rows].sort((a, b) =>
          sort === 'oldest' ? a.created_at.localeCompare(b.created_at) : sort === 'name' ? a.full_name.localeCompare(b.full_name) : sort === 'last_active' ? (b.last_active ?? '').localeCompare(a.last_active ?? '') : b.created_at.localeCompare(a.created_at));
        const off = d['offset'] ?? 0;
        return { total: rows.length, rows: rows.slice(off, off + (d['limit'] ?? 25)).map(({ devices, ...u }) => u) };
      }
      case 'users.get': {
        const u = users.find((x) => x.id === d['id']);
        if (!u) throw fail(404, 'not_found', 'That user was not found.');
        const grant = grants.get(u.id);
        const viaGrant = !can(me!.role, 'users.activity') && can(me!.role, 'support.diagnostics') && !!grant;
        const counts = can(me!.role, 'users.activity') || viaGrant;
        if (viaGrant) record(me, 'user.diagnostics_view', { entity_type: 'user', entity_id: u.id });
        return {
          ...u, locale: 'en-IN', timezone: 'Asia/Kolkata', email_verified: !!u.email && u.verified, phone_verified: !!u.phone && u.verified, banned_until: u.status === 'active' ? null : '2125-01-01T00:00:00Z',
          providers: [u.method], status: { status: u.status, reason: u.status === 'blocked' ? 'Abusive support messages' : u.status === 'deactivated' ? 'Requested by the user' : undefined },
          devices: can(me!.role, 'users.devices') ? u.devices : undefined, push_devices: 0, mailboxes: [{ provider: 'gmail', status: 'active', last_synced_at: iso(3600_000) }], consents: ['terms', 'privacy', 'sms_access'],
          support_access: grant ? { granted_at: iso(DAY), expires_at: grant, ticket_id: tickets[0].id } : null,
          tickets: can(me!.role, 'support.view') ? tickets.filter((t) => t.user_id === u.id) : undefined,
          deletion_requests: can(me!.role, 'deletion.view') ? deletions.filter((x) => x.user_id === u.id) : undefined,
          counts: counts ? { transactions: 212, bank_accounts: 3, bills: 6, chit_funds: 1, lent: 2, borrowed: 0, interest_accounts: 2, calendar_events: 14, notes: 9, trips: 1, warranties: 2, vault_documents: 4, documents: 7, messages: 540, ai_errors_7d: 0 } : null,
          counts_source: counts ? (viaGrant ? 'user_grant' : 'admin') : null,
        };
      }
      case 'users.login_history':
        return Array.from({ length: 12 }, (_, i) => ({ at: iso(i * 1.7 * DAY), event: pick(['signed_in', 'otp_sent', 'otp_verified', 'signed_in', 'sign_in_failed']), channel: 'email', detail: null, ip: `198.51.100.${i + 4}`, user_agent: 'Nexora/0.1.0 Android 14' }));
      case 'users.set_status': {
        const u = users.find((x) => x.id === d['id'])!;
        if (d['status'] !== 'active' && String(d['reason'] ?? '').length < 3) throw fail(400, 'validation', 'Give a reason (it is kept in the audit log).');
        const verb = d['status'] === 'blocked' ? 'user.block' : d['status'] === 'deactivated' ? 'user.deactivate' : u.status === 'blocked' ? 'user.unblock' : 'user.activate';
        record(me, verb, { entity_type: 'user', entity_id: u.id, before: { status: u.status }, after: { status: d['status'], reason: d['reason'] } });
        u.status = d['status'];
        return { status: u.status };
      }
      case 'users.set_plan': {
        const u = users.find((x) => x.id === d['id'])!;
        record(me, 'user.role_change', { entity_type: 'user', entity_id: u.id, before: { plan: u.plan }, after: { plan: d['plan'] } });
        u.plan = d['plan'];
        return { plan: u.plan };
      }

      case 'deletion.list':
        return deletions.filter((x) => !d['status'] || x.status === d['status']);
      case 'deletion.create': {
        const u = users.find((x) => x.id === d['user_id'])!;
        if (deletions.some((x) => x.user_id === u.id && ['pending', 'approved'].includes(x.status))) throw fail(409, 'conflict', 'This user already has an open deletion request.');
        const r: DeletionRequest = { id: uid(), user_id: u.id, contact_masked: u.email.slice(0, 2) + '***', source: d['source'], reason: d['reason'] ?? '', status: 'pending', requested_at: new Date().toISOString(), decided_at: null, decision_note: '', completed_at: null, user: { full_name: u.full_name, email: u.email } };
        deletions.unshift(r);
        record(me, 'user.deletion_requested', { entity_type: 'account_deletion_requests', entity_id: r.id, after: { ...r } });
        return r;
      }
      case 'deletion.decide': {
        const r = deletions.find((x) => x.id === d['id'])!;
        if (d['decision'] === 'reject' && String(d['note'] ?? '').length < 3) throw fail(400, 'validation', 'Say why the request is rejected.');
        const before = { status: r.status };
        r.status = ({ approve: 'approved', reject: 'rejected', cancel: 'cancelled' } as const)[d['decision'] as 'approve'];
        r.decided_at = new Date().toISOString();
        r.decision_note = d['note'] ?? '';
        record(me, `user.deletion_${d['decision']}`, { entity_type: 'account_deletion_requests', entity_id: r.id, before, after: { status: r.status } });
        return r;
      }
      case 'deletion.execute': {
        const r = deletions.find((x) => x.id === d['id'])!;
        const u = users.find((x) => x.id === r.user_id);
        if (!u || r.status !== 'approved') throw fail(409, 'conflict', 'Only an approved request for an existing account can be carried out.');
        if (![u.email, u.phone, u.id].includes(String(d['confirm']).toLowerCase())) throw fail(400, 'confirm', 'Type the account’s email, mobile number or id exactly to confirm.');
        users.splice(users.indexOf(u), 1);
        r.status = 'completed';
        r.completed_at = new Date().toISOString();
        r.user_id = null;
        record(me, 'user.deletion_completed', { entity_type: 'account_deletion_requests', entity_id: r.id });
        return r;
      }

      case 'admins.list':
        return admins;
      case 'admins.directory':
        return admins.map((a) => ({ id: a.id, email: a.email, full_name: a.full_name, role: a.role, status: a.status, can_support: can(a.role, 'support.manage') }));
      case 'admins.invite': {
        if (admins.some((a) => a.email === d['email'])) throw fail(409, 'conflict', 'An administrator with this email already exists.');
        const a: AdminAccount = { id: uid(), email: d['email'], full_name: d['full_name'], role: d['role'], status: 'invited', two_factor: false, last_login_at: null, last_login_ip: null, locked_until: null, password_changed_at: null, created_at: new Date().toISOString() };
        admins.push(a);
        record(me, 'admin.invite', { entity_type: 'admin_accounts', entity_id: a.id, after: { email: a.email, role: a.role } });
        return { id: a.id, setup_token: 'dev-' + uid(), expires_at: iso(-3 * DAY) };
      }
      case 'admins.update': {
        const a = admins.find((x) => x.id === d['id'])!;
        if (a.id === me!.id && (d['role'] || d['status'])) throw fail(403, 'forbidden', 'You cannot change your own role or status. Ask another Super Admin.');
        if (a.role === 'super_admin' && (d['role'] && d['role'] !== 'super_admin' || d['status'] === 'disabled') && admins.filter((x) => x.role === 'super_admin' && x.status === 'active' && x !== a).length === 0)
          throw fail(409, 'last_super_admin', 'Nexora must keep at least one active Super Admin.');
        const before = { role: a.role, status: a.status, full_name: a.full_name };
        Object.assign(a, Object.fromEntries(Object.entries(d).filter(([k, v]) => k !== 'id' && v !== undefined)));
        record(me, d['role'] ? 'admin.role_change' : d['status'] === 'disabled' ? 'admin.disable' : d['status'] ? 'admin.enable' : 'admin.update', { entity_type: 'admin_accounts', entity_id: a.id, before, after: { role: a.role, status: a.status, full_name: a.full_name } });
        return a;
      }
      case 'admins.reset_access': {
        const a = admins.find((x) => x.id === d['id'])!;
        if (a.id === me!.id) throw fail(403, 'forbidden', 'Use “Change password” for your own account.');
        a.two_factor = false;
        record(me, 'admin.reset_access', { entity_type: 'admin_accounts', entity_id: a.id });
        return { setup_token: 'dev-' + uid(), expires_at: iso(-DAY) };
      }
      case 'admins.revoke_sessions':
      case 'admins.unlock':
        record(me, action === 'admins.unlock' ? 'admin.unlock' : 'admin.sessions_revoked', { entity_type: 'admin_accounts', entity_id: d['id'] });
        return { ok: true };
      case 'roles.matrix':
        return { roles: ADMIN_ROLES.map((r) => ({ key: r, label: ROLE_LABELS[r], permissions: ROLE_PERMISSIONS[r] })), permissions: Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description })) };

      case 'features.list':
        return features;
      case 'features.update': {
        const f = features.find((x) => x.key === d['key'])!;
        const before = Object.fromEntries(Object.keys(d['patch']).map((k) => [k, (f as Data)[k]]));
        Object.assign(f, d['patch'], { updated_at: new Date().toISOString() });
        record(me, 'feature.update', { entity_type: 'app_features', entity_id: f.key, before, after: d['patch'] });
        return f;
      }
      case 'categories.list':
        return categories.filter((c) => !d['domain'] || c.domain === d['domain']);
      case 'categories.create': {
        const c: DefaultCategory = { id: uid(), key: String(d['name']).toLowerCase().replace(/[^a-z0-9]+/g, '_'), active: true, updated_at: new Date().toISOString(), ...d } as DefaultCategory;
        if (categories.some((x) => x.domain === c.domain && x.key === c.key)) throw fail(409, 'conflict', 'That name or key is already in use.');
        categories.push(c);
        record(me, 'category.create', { entity_type: 'default_categories', entity_id: c.id, after: { ...c } });
        return c;
      }
      case 'categories.update': {
        const c = categories.find((x) => x.id === d['id'])!;
        const before = { ...c };
        Object.assign(c, d['patch']);
        record(me, d['patch'].active === false ? 'category.deactivate' : 'category.update', { entity_type: 'default_categories', entity_id: c.id, before, after: { ...c } });
        return c;
      }
      case 'content.list':
        return content;
      case 'content.create': {
        const c = { id: uid(), slug: d['slug'] || String(d['title']).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80), published_at: d['status'] === 'published' ? new Date().toISOString() : null, updated_at: new Date().toISOString(), ...d } as ContentItem;
        content.push(c);
        record(me, d['status'] === 'published' ? 'content.publish' : 'content.create', { entity_type: 'app_content', entity_id: c.id, after: { title: c.title } });
        return c;
      }
      case 'content.update': {
        const c = content.find((x) => x.id === d['id'])!;
        const before = { status: c.status, title: c.title };
        Object.assign(c, d['patch'], { updated_at: new Date().toISOString() });
        record(me, d['patch'].status === 'published' && before.status !== 'published' ? 'content.publish' : 'content.update', { entity_type: 'app_content', entity_id: c.id, before, after: { status: c.status, title: c.title } });
        return c;
      }
      case 'content.delete': {
        const i = content.findIndex((x) => x.id === d['id']);
        if (content[i].status === 'published') throw fail(409, 'conflict', 'Archive published content before deleting it.');
        record(me, 'content.delete', { entity_type: 'app_content', entity_id: content[i].id, before: { title: content[i].title } });
        content.splice(i, 1);
        return { ok: true };
      }
      case 'templates.list':
        return templates;
      case 'templates.create': {
        const t = { id: uid(), ...d } as Template;
        templates.push(t);
        record(me, 'template.create', { entity_type: 'admin_notification_templates', entity_id: t.id, after: { ...t } });
        return t;
      }
      case 'templates.update': {
        const t = templates.find((x) => x.id === d['id'])!;
        Object.assign(t, d['patch']);
        record(me, 'template.update', { entity_type: 'admin_notification_templates', entity_id: t.id, after: { ...t } });
        return t;
      }
      case 'templates.delete':
        templates.splice(templates.findIndex((x) => x.id === d['id']), 1);
        record(me, 'template.delete', { entity_type: 'admin_notification_templates', entity_id: d['id'] });
        return { ok: true };
      case 'notifications.preview': {
        const a = d['audience'];
        const unresolved = a.type === 'users' ? a.identifiers.filter((x: string) => !users.some((u) => [u.id, u.email, u.phone].includes(x.toLowerCase()))) : [];
        return { recipients: audienceIds(a).length, unresolved };
      }
      case 'notifications.send': {
        const n = audienceIds(d['audience']).length;
        if (!n) throw fail(400, 'validation', 'No users match this audience.');
        if (n !== d['expected_recipients']) throw fail(409, 'audience_changed', `The audience is now ${n} users. Preview again before sending.`);
        const b: Broadcast = { id: uid(), kind: d['kind'], title: d['title'], body: d['body'], link: d['link'] ?? null, audience: d['audience'], recipients: n, pushes: 0, push_status: 'skipped', opened: 0, created_by_email: me!.email, created_at: new Date().toISOString() };
        broadcasts.unshift(b);
        record(me, 'notification.publish', { entity_type: 'admin_broadcasts', entity_id: b.id, after: { title: b.title, kind: b.kind, audience: b.audience, recipients: n } });
        return { id: b.id, recipients: n, pushes: 0, push_status: 'skipped' };
      }
      case 'notifications.history':
        return broadcasts;

      case 'support.list': {
        let rows = tickets.filter((t) =>
          (!d['status'] || (d['status'] === 'active' ? ['open', 'in_progress', 'waiting_user'].includes(t.status) : t.status === d['status'])) &&
          (!d['priority'] || t.priority === d['priority']) && (!d['category'] || t.category === d['category']) &&
          (!d['assigned'] || (d['assigned'] === 'me' ? t.assigned_to === me!.id : d['assigned'] === 'unassigned' ? !t.assigned_to : t.assigned_to === d['assigned'])) &&
          (!d['user_id'] || t.user_id === d['user_id']) &&
          (!d['q'] || String(t.number) === String(d['q']).replace('#', '') || t.subject.toLowerCase().includes(String(d['q']).toLowerCase())));
        rows = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
        const off = d['offset'] ?? 0;
        return { total: rows.length, rows: rows.slice(off, off + (d['limit'] ?? 25)) };
      }
      case 'support.get': {
        const t = tickets.find((x) => x.id === d['id']);
        if (!t) throw fail(404, 'not_found', 'That ticket was not found.');
        const g = t.user_id ? grants.get(t.user_id) : null;
        return { ticket: t, events: ticketEvents.filter((e) => e.ticket_id === t.id), support_access: g ? { granted_at: iso(DAY), expires_at: g, ticket_id: t.id } : null, account_status: { status: users.find((u) => u.id === t.user_id)?.status ?? 'active' } };
      }
      case 'support.create': {
        const u = users.find((x) => x.id === d['user_id']);
        const t: Ticket = { id: uid(), number: 1001 + tickets.length, subject: d['subject'], description: d['description'], category: d['category'], priority: d['priority'], status: 'open', source: 'admin', assigned_to: null, resolution: '', user_id: u?.id ?? null, contact_email: d['contact_email'] ?? null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), resolved_at: null, user: u ? { full_name: u.full_name, email: u.email } : null };
        tickets.unshift(t);
        ticketEvents.push({ id: ticketEvents.length + 1, ticket_id: t.id, at: t.created_at, author_type: 'admin', author_admin_id: me!.id, kind: 'created', body: '', internal: false, from_value: null, to_value: null });
        record(me, 'support.create', { entity_type: 'support_tickets', entity_id: t.id, after: { subject: t.subject } });
        return t;
      }
      case 'support.update': {
        const t = tickets.find((x) => x.id === d['id'])!;
        if (['resolved', 'closed'].includes(d['status']) && !(d['resolution'] ?? t.resolution)) throw fail(400, 'validation', 'Add a resolution note before resolving or closing.');
        const before = { status: t.status, priority: t.priority, category: t.category, assigned_to: t.assigned_to };
        for (const [k, kind] of [['status', 'status'], ['priority', 'priority'], ['category', 'category'], ['assigned_to', 'assignment']] as const) {
          if (d[k] !== undefined && d[k] !== t[k]) ticketEvents.push({ id: ticketEvents.length + 1, ticket_id: t.id, at: new Date().toISOString(), author_type: 'admin', author_admin_id: me!.id, kind, body: '', internal: false, from_value: t[k], to_value: d[k] });
        }
        Object.assign(t, Object.fromEntries(Object.entries(d).filter(([k, v]) => k !== 'id' && v !== undefined)), { updated_at: new Date().toISOString() });
        if (d['status'] === 'resolved') t.resolved_at = new Date().toISOString();
        record(me, 'support.update', { entity_type: 'support_tickets', entity_id: t.id, before, after: { status: t.status, priority: t.priority, category: t.category, assigned_to: t.assigned_to } });
        return t;
      }
      case 'support.comment': {
        const e = { id: ticketEvents.length + 1, ticket_id: d['id'], at: new Date().toISOString(), author_type: 'admin' as const, author_admin_id: me!.id, kind: 'comment', body: d['body'], internal: !!d['internal'], from_value: null, to_value: null };
        ticketEvents.push(e);
        return e;
      }

      case 'audit.search': {
        const rows = audit.filter((a) =>
          (!d['admin_id'] || a.admin_id === d['admin_id']) && (!d['action'] || a.action.startsWith(d['action'])) &&
          (!d['entity_type'] || a.entity_type === d['entity_type']) && (!d['entity_id'] || a.entity_id === d['entity_id']) &&
          (!d['from'] || a.at.slice(0, 10) >= d['from']) && (!d['to'] || a.at.slice(0, 10) <= d['to']));
        const off = d['offset'] ?? 0;
        return { total: rows.length, rows: rows.slice(off, off + (d['limit'] ?? 50)) };
      }
      case 'audit.verify':
        record(me, 'audit.verify', { metadata: { ok: true, checked: audit.length } });
        return { ok: true, checked: audit.length, first_bad_seq: null };

      case 'settings.list':
        return settings;
      case 'settings.update': {
        const s = settings.find((x) => x.key === d['key']);
        if (!s) throw fail(400, 'validation', 'That setting cannot be changed here.');
        record(me, 'config.update', { entity_type: 'app_settings', entity_id: s.key, before: { value: s.value }, after: { value: d['value'] } });
        s.value = d['value'];
        s.updated_at = new Date().toISOString();
        return s;
      }
    }
    throw fail(404, 'unknown_action', 'Unknown action.');
  }
}

export type { AdminRole };
