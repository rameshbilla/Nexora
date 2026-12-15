import type { AdminRole, Permission } from './permissions';

export interface AdminMe {
  id: string;
  email: string;
  full_name: string;
  role: AdminRole;
  permissions: Permission[];
}

export interface Paged<T> {
  total: number;
  rows: T[];
}

export interface DayCount {
  day: string;
  count: number;
}

export interface Health {
  checked_at: string;
  database: { ok: boolean; size_bytes: number };
  jobs: { name: string; schedule: string; active: boolean; last_status: string | null; last_run: string | null; last_message: string | null }[];
  ai_24h: Record<string, number>;
  mailboxes: Record<string, number>;
  user_auth_failures_24h: number;
  admin_login_failures_24h: number;
  notifications_24h: number;
  pending_deletions: number;
  urgent_tickets: number;
  db_latency_ms?: number;
  config?: { push: boolean; ai: boolean; encryption_key: boolean; console_origins: number };
}

export interface Dashboard {
  generated_at: string;
  users: { total: number; active: number; inactive: number; deactivated: number; blocked: number; new_today: number; new_7d: number; new_30d: number; dau: number; mau: number };
  signups: DayCount[];
  dau_series: DayCount[];
  app_versions: { version: string; users: number }[];
  platforms: { platform: string; users: number }[];
  os_versions: { os: string; users: number }[];
  device_models: { model: string; users: number }[];
  push_devices: number;
  support?: { open: number; in_progress: number; waiting_user: number; urgent: number; resolved_7d: number };
  deletion_requests_pending?: number;
  health: Health;
}

export type UserStatus = 'active' | 'deactivated' | 'blocked';

export interface UserRow {
  id: string;
  email: string;
  phone: string | null;
  full_name: string;
  plan: 'free' | 'premium';
  created_at: string;
  last_sign_in_at: string | null;
  verified: boolean;
  method: 'email' | 'phone' | 'google';
  status: UserStatus;
  last_active: string | null;
  app_version: string | null;
}

export interface UserDetail {
  id: string;
  email: string;
  phone: string | null;
  full_name: string;
  plan: 'free' | 'premium';
  locale: string;
  timezone: string;
  created_at: string;
  last_sign_in_at: string | null;
  email_verified: boolean;
  phone_verified: boolean;
  banned_until: string | null;
  providers: string[];
  status: { status: UserStatus; reason?: string; changed_by?: string; changed_at?: string };
  last_active: string | null;
  devices?: { platform: string; os_version: string; device_model: string; app_version: string; first_seen_at: string; last_seen_at: string }[];
  push_devices: number;
  mailboxes: { provider: string; status: string; last_synced_at: string | null }[];
  consents: string[];
  support_access: { granted_at: string; expires_at: string; ticket_id: string | null } | null;
  tickets?: { id: string; number: number; subject: string; status: string; priority: string; created_at: string }[];
  deletion_requests?: DeletionRequest[];
  counts: Record<string, number> | null;
  counts_source: 'admin' | 'user_grant' | null;
}

export interface LoginEvent {
  at: string;
  event: string;
  channel: string;
  detail: string | null;
  ip: string | null;
  user_agent: string | null;
}

export interface DeletionRequest {
  id: string;
  user_id: string | null;
  contact_masked: string | null;
  source: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'completed';
  requested_at: string;
  decided_at: string | null;
  decision_note: string;
  completed_at: string | null;
  user?: { full_name: string; email: string } | null;
}

export interface AdminAccount {
  id: string;
  email: string;
  full_name: string;
  role: AdminRole;
  status: 'invited' | 'active' | 'disabled';
  two_factor: boolean;
  last_login_at: string | null;
  last_login_ip: string | null;
  locked_until: string | null;
  password_changed_at: string | null;
  created_at: string;
}

export interface DirectoryEntry {
  id: string;
  email: string;
  full_name: string;
  role: AdminRole;
  status: string;
  can_support: boolean;
}

export interface Feature {
  key: string;
  name: string;
  description: string;
  route: string | null;
  enabled: boolean;
  plans: ('free' | 'premium')[];
  maintenance: boolean;
  maintenance_message: string;
  min_app_version: string;
  sort_order: number;
  updated_at: string;
}

export type CategoryDomain = 'income' | 'expense' | 'chit' | 'lending' | 'borrowing' | 'bank_account' | 'calendar_event';

export interface DefaultCategory {
  id: string;
  domain: CategoryDomain;
  key: string;
  name: string;
  icon: string;
  color: string;
  sort_order: number;
  active: boolean;
  updated_at: string;
}

export interface ContentItem {
  id: string;
  kind: 'faq' | 'help_article' | 'banner' | 'policy';
  slug: string;
  title: string;
  body: string;
  status: 'draft' | 'published' | 'archived';
  plans: ('free' | 'premium')[];
  sort_order: number;
  published_at: string | null;
  updated_at: string;
}

export type NotificationKind = 'announcement' | 'app_update' | 'maintenance' | 'feature' | 'targeted';

export interface Template {
  id: string;
  name: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string | null;
}

export type Audience =
  | { type: 'all' }
  | { type: 'plan'; plans: ('free' | 'premium')[] }
  | { type: 'users'; identifiers: string[] }
  | { type: 'inactive' | 'active' | 'new'; days: number }
  | { type: 'app_version_below'; version: string };

export interface Broadcast {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string | null;
  audience: Record<string, unknown>;
  recipients: number;
  pushes: number;
  push_status: string;
  opened: number;
  created_by_email: string | null;
  created_at: string;
}

export interface Ticket {
  id: string;
  number: number;
  subject: string;
  description?: string;
  category: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'open' | 'in_progress' | 'waiting_user' | 'resolved' | 'closed';
  source: string;
  assigned_to: string | null;
  resolution?: string;
  user_id: string | null;
  contact_email: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  user?: { id?: string; full_name: string; email: string; phone?: string | null; plan?: string } | null;
}

export interface TicketEvent {
  id: number;
  at: string;
  author_type: 'user' | 'admin' | 'system';
  author_admin_id: string | null;
  kind: string;
  body: string;
  internal: boolean;
  from_value: string | null;
  to_value: string | null;
}

export interface AuditRow {
  id: number;
  seq: number;
  at: string;
  admin_id: string | null;
  admin_email: string | null;
  admin_role: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  user_agent: string | null;
  hash: string;
}

export interface Setting {
  key: string;
  value: unknown;
  description: string;
  is_public: boolean;
  updated_at: string;
}

export interface Analytics {
  from: string;
  to: string;
  registrations: DayCount[];
  active: { day: string; dau: number; wau: number; mau: number }[];
  feature_usage: { feature: string; users: number; records: number }[];
  app_versions: { version: string; users: number }[];
  platforms: { platform: string; users: number }[];
  os_versions: { os: string; users: number }[];
  device_models: { model: string; users: number }[];
  support: {
    created: number;
    by_day: DayCount[];
    by_status: Record<string, number>;
    by_category: Record<string, number>;
    by_priority: Record<string, number>;
    avg_resolution_hours: number | null;
  };
  notifications: { broadcasts: number; recipients: number };
}
