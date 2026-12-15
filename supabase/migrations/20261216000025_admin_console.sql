-- Nexora · 0025 · Admin Console
--
-- Backing store for the separate web Admin Console (projects/admin) and its `admin-api` Edge
-- Function. Purely additive: no existing table, column or function used by the mobile app is
-- changed, except one nullable column (`notifications.broadcast_id`).
--
-- Principles
--  * Admins are NOT Supabase Auth users. They live in `admin_accounts` with PBKDF2 password hashes
--    and encrypted TOTP secrets, written only by the admin-api function (service role).
--  * No admin table is visible to app users (anon / authenticated): RLS on, no policies, no grants.
--  * Every admin mutation goes through `admin_mutate`, which changes the row AND writes the audit
--    record in one transaction, so there is no unaudited change.
--  * `admin_audit_logs` is append-only (privileges revoked, even from service_role; triggers block
--    UPDATE / DELETE / TRUNCATE) and hash-chained so tampering is detectable.
--  * Admin read functions return account metadata and record COUNTS only, never amounts, balances,
--    message text, note text or any other financial detail.

-- =============================================================================================
-- 1. Admin identities, sessions, one-time links
-- =============================================================================================

create table public.admin_accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  full_name text not null default '' check (char_length(full_name) <= 80),
  role text not null check (role in ('super_admin', 'admin', 'support_admin', 'content_admin')),
  status text not null default 'invited' check (status in ('invited', 'active', 'disabled')),
  -- 'pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>'; null until the invite is accepted.
  password_hash text check (password_hash is null or password_hash like 'pbkdf2-sha256$%'),
  -- AES-256-GCM encrypted base32 TOTP secrets ('v1.<iv>.<ciphertext>'). The key is a function secret.
  totp_secret_enc text,
  totp_pending_enc text,
  totp_last_step bigint not null default 0, -- replay protection: a code's time step is accepted once
  failed_attempts int not null default 0,
  locked_until timestamptz,
  password_changed_at timestamptz,
  last_login_at timestamptz,
  last_login_ip text check (char_length(last_login_ip) <= 64),
  created_by uuid references public.admin_accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index admin_accounts_email on public.admin_accounts (email);
create trigger admin_accounts_updated_at before update on public.admin_accounts
  for each row execute function public.set_updated_at();

create table public.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.admin_accounts (id) on delete cascade,
  token_hash text not null unique, -- SHA-256 of the bearer token; the token itself is never stored
  stage text not null check (stage in ('mfa', 'active')),
  mfa_attempts int not null default 0,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoke_reason text check (char_length(revoke_reason) <= 60),
  ip text check (char_length(ip) <= 64),
  user_agent text check (char_length(user_agent) <= 300)
);
create index admin_sessions_admin on public.admin_sessions (admin_id, created_at desc);

create table public.admin_tokens (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.admin_accounts (id) on delete cascade,
  purpose text not null check (purpose in ('invite', 'reset')),
  token_hash text not null unique,
  created_by uuid references public.admin_accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index admin_tokens_admin on public.admin_tokens (admin_id, purpose);

-- =============================================================================================
-- 2. Tamper-evident audit log
-- =============================================================================================

create table public.admin_audit_logs (
  id bigint generated always as identity primary key,
  seq bigint not null unique,                -- chain order, assigned under a lock
  at timestamptz not null default clock_timestamp(),
  admin_id uuid,                             -- deliberately no FK: rows must never be rewritten
  admin_email text,
  admin_role text,
  action text not null check (char_length(action) <= 80),
  entity_type text check (char_length(entity_type) <= 60),
  entity_id text check (char_length(entity_id) <= 120),
  before jsonb,
  after jsonb,
  metadata jsonb not null default '{}',
  ip text check (char_length(ip) <= 64),
  user_agent text check (char_length(user_agent) <= 300),
  session_id uuid,
  prev_hash text not null,
  hash text not null
);
create index admin_audit_at on public.admin_audit_logs (at desc);
create index admin_audit_admin on public.admin_audit_logs (admin_id, at desc);
create index admin_audit_entity on public.admin_audit_logs (entity_type, entity_id);
create index admin_audit_action on public.admin_audit_logs (action, at desc);

create or replace function public.admin_audit_row_hash(r public.admin_audit_logs)
returns text language sql stable set search_path = '' as $$
  select encode(extensions.digest(
    r.prev_hash || '|' || r.seq::text || '|' || to_char(r.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' ||
    coalesce(r.admin_id::text, '') || '|' || r.action || '|' || coalesce(r.entity_type, '') || '|' || coalesce(r.entity_id, '') || '|' ||
    coalesce(r.before::text, '') || '|' || coalesce(r.after::text, '') || '|' || r.metadata::text || '|' ||
    coalesce(r.ip, '') || '|' || coalesce(r.session_id::text, ''),
    'sha256'), 'hex');
$$;

create or replace function public.admin_audit_chain()
returns trigger language plpgsql set search_path = '' as $$
declare
  last_seq bigint;
  last_hash text;
begin
  -- Serialise writers so every row links to the one before it.
  perform pg_advisory_xact_lock(hashtext('nexora.admin_audit_chain'));
  select seq, hash into last_seq, last_hash from public.admin_audit_logs order by seq desc limit 1;
  new.seq := coalesce(last_seq, 0) + 1;
  new.prev_hash := coalesce(last_hash, 'genesis');
  new.at := clock_timestamp();
  new.hash := public.admin_audit_row_hash(new);
  return new;
end;
$$;
create trigger admin_audit_chain before insert on public.admin_audit_logs
  for each row execute function public.admin_audit_chain();

create or replace function public.admin_audit_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Only the retention job may remove rows, and only rows older than two years.
  if tg_op = 'DELETE' then
    if current_setting('nexora.audit_retention', true) = 'on' and old.at < now() - interval '2 years' then
      return old;
    end if;
  end if;
  raise exception 'admin audit log is append-only' using errcode = '42501';
end;
$$;
create trigger admin_audit_no_update before update or delete on public.admin_audit_logs
  for each row execute function public.admin_audit_immutable();
create trigger admin_audit_no_truncate before truncate on public.admin_audit_logs
  for each statement execute function public.admin_audit_immutable();

-- Secrets never reach the audit trail.
create or replace function public.admin_redact(p jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when p is null then null
    else p - array['password_hash', 'totp_secret_enc', 'totp_pending_enc', 'token_hash', 'totp_last_step'] end;
$$;

create or replace function public.admin_audit_write(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  new_id bigint;
begin
  if coalesce(p ->> 'action', '') = '' then
    raise exception 'audit action required' using errcode = '22023';
  end if;
  insert into public.admin_audit_logs (seq, prev_hash, hash, admin_id, admin_email, admin_role, action, entity_type, entity_id,
                                       before, after, metadata, ip, user_agent, session_id)
  values (0, '', '', nullif(p ->> 'admin_id', '')::uuid, left(p ->> 'admin_email', 254), left(p ->> 'admin_role', 40),
          left(p ->> 'action', 80), left(p ->> 'entity_type', 60), left(p ->> 'entity_id', 120),
          public.admin_redact(p -> 'before'), public.admin_redact(p -> 'after'), coalesce(p -> 'metadata', '{}'::jsonb),
          left(p ->> 'ip', 64), left(p ->> 'user_agent', 300), nullif(p ->> 'session_id', '')::uuid)
  returning id into new_id;
  return new_id;
end;
$$;

-- =============================================================================================
-- 3. App configuration managed by admins (read by the app through get_app_config)
-- =============================================================================================

create or replace function public.semver_parts(v text)
returns int[] language sql immutable set search_path = '' as $$
  select case when v ~ '^\d{1,4}\.\d{1,4}\.\d{1,4}$' then string_to_array(v, '.')::int[] else array[0, 0, 0] end;
$$;

create table public.app_features (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  route text check (route is null or route ~ '^/[a-z0-9/_-]*$'),
  enabled boolean not null default true,
  plans text[] not null default '{free,premium}' check (plans <@ array['free', 'premium']::text[] and cardinality(plans) >= 1),
  maintenance boolean not null default false,
  maintenance_message text not null default '' check (char_length(maintenance_message) <= 300),
  min_app_version text not null default '0.0.0' check (min_app_version ~ '^\d{1,4}\.\d{1,4}\.\d{1,4}$'),
  sort_order int not null default 100,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create trigger app_features_updated_at before update on public.app_features
  for each row execute function public.set_updated_at();

insert into public.app_features (key, name, description, route, sort_order) values
  ('money',         'Daily Money Manager',          'Income, expenses and transfers',              '/money',          10),
  ('chits',         'Chit Fund Manager',            'Chit funds and instalments',                  '/chits',          20),
  ('lending',       'Lending & Borrowing Manager',  'Money lent and borrowed, with interest',      '/lending',        30),
  ('bank_interest', 'Bank Interest Tracker',        'Interest on savings, FD and RD',              '/bank-interest',  40),
  ('calendar',      'Calendar & Events',            'Birthdays, anniversaries, family events',     '/events',         50),
  ('notes',         'Smart Notes',                  'Lists, ideas and reminders',                  '/notes',          60),
  ('messages',      'SMS & Email Inbox',            'Bank alerts, bills and OTPs from messages',   '/messages',       70),
  ('bills',         'Bills',                        'Utility and card bills',                      '/finance/bills',  80),
  ('policies',      'Insurance & Loans',            'Policies, loans and EMIs',                    '/finance/policies', 90),
  ('trips',         'Trip Expenses',                'Shared trip expenses and settlements',        '/trips',         100),
  ('warranties',    'Warranties',                   'Product warranties and claims',               '/warranties',    110),
  ('vault',         'Personal Vault',               'IDs, certificates and documents',             '/vault',         120),
  ('documents',     'Documents',                    'Uploaded files',                              '/documents',     130),
  ('passwords',     'Password Vault',               'Saved logins (encrypted on the phone)',       '/settings/passwords', 140),
  ('assistant',     'AI Assistant',                 'Answers from the user''s own data',           '/assistant',     150),
  ('reports',       'Reports & Net Worth',          'Monthly report, overview and net worth',      '/finance/report', 160)
on conflict (key) do nothing;

create table public.app_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,60}$'),
  value jsonb not null,
  description text not null default '',
  is_public boolean not null default false, -- public settings are returned to the app by get_app_config()
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create trigger app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();

insert into public.app_settings (key, value, description, is_public) values
  ('maintenance_mode', '{"enabled": false, "message": ""}', 'Whole-app maintenance banner', true),
  ('min_app_version', '"0.1.0"', 'Oldest app version allowed to sign in (app shows an update screen below it)', true),
  ('latest_app_version', '"0.1.0"', 'Newest released app version', true),
  ('update_message', '"A new version of Nexora is available."', 'Text shown with the update prompt', true),
  ('support_email', '"support@nexora.app"', 'Support contact shown in the app', true),
  ('admin_session_idle_minutes', '30', 'Admin console: sign out after this many idle minutes (5–120)', false),
  ('admin_session_max_hours', '12', 'Admin console: absolute session length in hours (1–24)', false),
  ('support_access_max_days', '7', 'Longest support-access grant a user can give (1–7 days)', false)
on conflict (key) do nothing;

-- Default categories per domain. Income / expense rows are mirrored into the built-in
-- (user_id is null) rows of transaction_categories, which the app already shows. Users' own
-- categories (user_id not null) are never touched. Deactivating a default never deletes the
-- built-in row, so no user's transactions lose their category.
create table public.default_categories (
  id uuid primary key default gen_random_uuid(),
  domain text not null check (domain in ('income', 'expense', 'chit', 'lending', 'borrowing', 'bank_account', 'calendar_event')),
  key text not null check (key ~ '^[a-z0-9_]{1,40}$'),
  name text not null check (char_length(name) between 1 and 60),
  icon text not null default 'pricetag-outline' check (icon ~ '^[a-z0-9-]{1,60}$'),
  color text not null default 'violet' check (color in ('blue', 'green', 'orange', 'red', 'violet', 'amber', 'teal')),
  sort_order int not null default 100,
  active boolean not null default true,
  transaction_category_id uuid references public.transaction_categories (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (domain, key)
);
create trigger default_categories_updated_at before update on public.default_categories
  for each row execute function public.set_updated_at();

create or replace function public.default_categories_mirror()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  existing uuid;
begin
  if new.domain not in ('income', 'expense') then
    return new;
  end if;
  if new.transaction_category_id is null then
    select id into existing from public.transaction_categories where user_id is null and name = new.name;
    if existing is null then
      insert into public.transaction_categories (user_id, name, kind, icon, color)
      values (null, new.name, new.domain, new.icon, new.color)
      returning id into existing;
    end if;
    new.transaction_category_id := existing;
  else
    -- Only the shared built-in row; a user's own category can never be reached from here.
    update public.transaction_categories
       set name = new.name, icon = new.icon, color = new.color
     where id = new.transaction_category_id and user_id is null;
  end if;
  return new;
end;
$$;
create trigger default_categories_mirror before insert or update on public.default_categories
  for each row execute function public.default_categories_mirror();

-- Seed from the existing built-ins (linked, so nothing is duplicated) and the app's catalogs.
insert into public.default_categories (domain, key, name, icon, color, transaction_category_id, sort_order)
select tc.kind, left(trim(both '_' from regexp_replace(lower(tc.name), '[^a-z0-9]+', '_', 'g')), 40), tc.name, tc.icon, tc.color, tc.id,
       (row_number() over (partition by tc.kind order by tc.name))::int * 10
from public.transaction_categories tc
where tc.user_id is null and tc.kind in ('income', 'expense')
on conflict (domain, key) do nothing;

insert into public.default_categories (domain, key, name, icon, color, sort_order) values
  ('chit', 'monthly_chit', 'Monthly chit', 'people-outline', 'violet', 10),
  ('chit', 'auction_chit', 'Auction chit', 'hammer-outline', 'amber', 20),
  ('chit', 'fixed_chit', 'Fixed chit', 'lock-closed-outline', 'blue', 30),
  ('lending', 'family', 'Family', 'people-outline', 'violet', 10),
  ('lending', 'friend', 'Friend', 'happy-outline', 'blue', 20),
  ('lending', 'business', 'Business', 'briefcase-outline', 'teal', 30),
  ('lending', 'other', 'Other', 'ellipsis-horizontal-outline', 'violet', 90),
  ('borrowing', 'family', 'Family', 'people-outline', 'violet', 10),
  ('borrowing', 'friend', 'Friend', 'happy-outline', 'blue', 20),
  ('borrowing', 'gold_loan', 'Gold loan', 'diamond-outline', 'amber', 30),
  ('borrowing', 'other', 'Other', 'ellipsis-horizontal-outline', 'violet', 90),
  ('bank_account', 'savings', 'Savings account', 'wallet-outline', 'blue', 10),
  ('bank_account', 'current', 'Current account', 'briefcase-outline', 'teal', 20),
  ('bank_account', 'salary', 'Salary account', 'cash-outline', 'green', 30),
  ('bank_account', 'fixed_deposit', 'Fixed deposit', 'lock-closed-outline', 'amber', 40),
  ('bank_account', 'recurring_deposit', 'Recurring deposit', 'repeat-outline', 'violet', 50),
  ('calendar_event', 'birthday', 'Birthday', 'gift-outline', 'red', 10),
  ('calendar_event', 'anniversary', 'Marriage anniversary', 'heart-outline', 'red', 20),
  ('calendar_event', 'wedding', 'Wedding', 'heart-circle-outline', 'violet', 30),
  ('calendar_event', 'engagement', 'Engagement', 'diamond-outline', 'violet', 40),
  ('calendar_event', 'family', 'Family function', 'people-outline', 'orange', 50),
  ('calendar_event', 'personal', 'Personal event', 'person-outline', 'blue', 60),
  ('calendar_event', 'office', 'Office event', 'briefcase-outline', 'teal', 70),
  ('calendar_event', 'festival', 'Festival', 'sparkles-outline', 'amber', 80),
  ('calendar_event', 'holiday', 'Holiday', 'sunny-outline', 'amber', 90),
  ('calendar_event', 'travel', 'Travel', 'airplane-outline', 'blue', 100),
  ('calendar_event', 'medical', 'Medical appointment', 'medkit-outline', 'green', 110),
  ('calendar_event', 'school', 'School event', 'school-outline', 'green', 120),
  ('calendar_event', 'other', 'Other', 'calendar-outline', 'violet', 130)
on conflict (domain, key) do nothing;

create table public.app_content (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('faq', 'help_article', 'banner', 'policy')),
  slug text not null unique check (slug ~ '^[a-z0-9-]{1,80}$'),
  title text not null check (char_length(title) between 1 and 140),
  body text not null default '' check (char_length(body) <= 20000),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  plans text[] not null default '{free,premium}' check (plans <@ array['free', 'premium']::text[]),
  sort_order int not null default 100,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create trigger app_content_updated_at before update on public.app_content
  for each row execute function public.set_updated_at();

-- =============================================================================================
-- 4. Notifications
-- =============================================================================================

create table public.admin_notification_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('announcement', 'app_update', 'maintenance', 'feature', 'targeted')),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 1000),
  link text check (link is null or link ~ '^/[a-z0-9/_-]*$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create trigger admin_notification_templates_updated_at before update on public.admin_notification_templates
  for each row execute function public.set_updated_at();

create table public.admin_broadcasts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('announcement', 'app_update', 'maintenance', 'feature', 'targeted')),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 1000),
  link text check (link is null or link ~ '^/[a-z0-9/_-]*$'),
  audience jsonb not null,
  template_id uuid references public.admin_notification_templates (id) on delete set null,
  recipients int not null default 0,
  pushes int not null default 0,
  push_status text not null default 'skipped' check (push_status in ('skipped', 'sent', 'partial', 'failed')),
  created_by uuid not null references public.admin_accounts (id),
  created_at timestamptz not null default now()
);
create index admin_broadcasts_time on public.admin_broadcasts (created_at desc);

-- Lets the console show how many recipients opened a broadcast. Nullable: existing rows and the
-- app's own inserts are unaffected.
alter table public.notifications add column if not exists broadcast_id uuid references public.admin_broadcasts (id) on delete set null;
create index if not exists notifications_broadcast on public.notifications (broadcast_id) where broadcast_id is not null;

-- =============================================================================================
-- 5. User-side records: status, devices, activity, dashboard, support, deletion requests
-- =============================================================================================

create table public.user_account_status (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  status text not null check (status in ('active', 'deactivated', 'blocked')),
  reason text not null default '' check (char_length(reason) <= 500),
  changed_by uuid,
  changed_at timestamptz not null default now()
);

-- Reported by the app (app_heartbeat). Used for app-version and device statistics and DAU/MAU.
create table public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  install_id text not null check (char_length(install_id) between 8 and 64),
  platform text not null check (platform in ('android', 'ios', 'web')),
  os_version text not null default '' check (char_length(os_version) <= 40),
  device_model text not null default '' check (char_length(device_model) <= 80),
  app_version text not null default '' check (char_length(app_version) <= 20),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (user_id, install_id)
);
create index user_devices_seen on public.user_devices (last_seen_at desc);

create table public.user_activity_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
create index user_activity_day on public.user_activity_days (day);

create table public.user_dashboard_prefs (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  hidden text[] not null default '{}' check (cardinality(hidden) <= 50),
  item_order text[] not null default '{}' check (cardinality(item_order) <= 50),
  updated_at timestamptz not null default now()
);
create trigger user_dashboard_prefs_updated_at before update on public.user_dashboard_prefs
  for each row execute function public.set_updated_at();

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity (start with 1001) unique,
  user_id uuid default auth.uid() references public.profiles (id) on delete set null,
  contact_email text check (char_length(contact_email) <= 254),
  subject text not null check (char_length(subject) between 3 and 140),
  description text not null default '' check (char_length(description) <= 5000),
  category text not null default 'other' check (category in ('account', 'login', 'sync', 'notifications', 'feature', 'bug', 'data_privacy', 'billing', 'other')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting_user', 'resolved', 'closed')),
  source text not null default 'app' check (source in ('app', 'email', 'admin')),
  assigned_to uuid references public.admin_accounts (id) on delete set null,
  created_by_admin uuid references public.admin_accounts (id) on delete set null,
  resolution text not null default '' check (char_length(resolution) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  closed_at timestamptz
);
create index support_tickets_status on public.support_tickets (status, priority, created_at desc);
create index support_tickets_user on public.support_tickets (user_id, created_at desc);
create trigger support_tickets_updated_at before update on public.support_tickets
  for each row execute function public.set_updated_at();

-- Users may only open a plain ticket: workflow fields are admin-only.
create or replace function public.support_tickets_protect()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.user_id := auth.uid();
    new.status := 'open';
    new.priority := 'normal';
    new.source := 'app';
    new.assigned_to := null;
    new.created_by_admin := null;
    new.resolution := '';
    new.resolved_at := null;
    new.closed_at := null;
  end if;
  return new;
end;
$$;
create trigger support_tickets_protect before insert on public.support_tickets
  for each row execute function public.support_tickets_protect();

create table public.support_ticket_events (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  at timestamptz not null default now(),
  author_type text not null check (author_type in ('user', 'admin', 'system')),
  author_admin_id uuid references public.admin_accounts (id) on delete set null,
  author_user_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('created', 'comment', 'status', 'priority', 'assignment', 'category')),
  body text not null default '' check (char_length(body) <= 5000),
  internal boolean not null default false,
  from_value text check (char_length(from_value) <= 80),
  to_value text check (char_length(to_value) <= 80)
);
create index support_ticket_events_ticket on public.support_ticket_events (ticket_id, at);

create or replace function public.support_events_protect()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.author_type := 'user';
    new.author_user_id := auth.uid();
    new.author_admin_id := null;
    new.kind := 'comment';
    new.internal := false;
    new.from_value := null;
    new.to_value := null;
  end if;
  return new;
end;
$$;
create trigger support_events_protect before insert on public.support_ticket_events
  for each row execute function public.support_events_protect();

-- A user's explicit, time-limited permission for support staff to see diagnostics (record counts,
-- sync and device status) about their account. It never grants access to amounts or content.
create table public.support_access_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  ticket_id uuid references public.support_tickets (id) on delete cascade,
  scope text not null default 'diagnostics' check (scope in ('diagnostics')),
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > granted_at and expires_at <= granted_at + interval '7 days')
);
create index support_access_grants_user on public.support_access_grants (user_id, expires_at desc);

create table public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references public.profiles (id) on delete set null,
  subject_hash text, -- sha256('nexora:' || user_id): lets the record outlive the account without identifying it
  contact_masked text check (char_length(contact_masked) <= 120),
  source text not null default 'app' check (source in ('app', 'web', 'support', 'admin')),
  reason text not null default '' check (char_length(reason) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'completed')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.admin_accounts (id) on delete set null,
  decision_note text not null default '' check (char_length(decision_note) <= 1000),
  completed_at timestamptz
);
create index account_deletion_requests_status on public.account_deletion_requests (status, requested_at desc);

create or replace function public.deletion_requests_protect()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.user_id := auth.uid();
    new.status := 'pending';
    new.source := 'app';
    new.decided_at := null;
    new.decided_by := null;
    new.decision_note := '';
    new.completed_at := null;
    new.subject_hash := encode(extensions.digest('nexora:' || auth.uid()::text, 'sha256'), 'hex');
  end if;
  return new;
end;
$$;
create trigger deletion_requests_protect before insert on public.account_deletion_requests
  for each row execute function public.deletion_requests_protect();

-- =============================================================================================
-- 6. Row level security and privileges
-- =============================================================================================

do $$
declare t text;
begin
  foreach t in array array[
    'admin_accounts', 'admin_sessions', 'admin_tokens', 'admin_audit_logs', 'app_features', 'app_settings',
    'default_categories', 'app_content', 'admin_notification_templates', 'admin_broadcasts', 'user_account_status',
    'user_devices', 'user_activity_days', 'user_dashboard_prefs', 'support_tickets', 'support_ticket_events',
    'support_access_grants', 'account_deletion_requests'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
  -- Server-side access for the admin-api function (service role bypasses RLS, not privileges).
  foreach t in array array[
    'admin_accounts', 'admin_sessions', 'admin_tokens', 'app_features', 'app_settings', 'default_categories', 'app_content',
    'admin_notification_templates', 'admin_broadcasts', 'user_account_status', 'user_devices', 'user_activity_days',
    'user_dashboard_prefs', 'support_tickets', 'support_ticket_events', 'support_access_grants', 'account_deletion_requests'
  ]
  loop
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- The audit log: nobody gets table privileges, not even service_role. Writes go through
-- admin_audit_write / admin_mutate, reads through admin_audit_search (security definer).
revoke all on public.admin_audit_logs from service_role;

-- App users: their own dashboard layout.
create policy dashboard_prefs_own on public.user_dashboard_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.user_dashboard_prefs to authenticated;

-- App users: open tickets and comment on their own; never see internal notes.
create policy tickets_own_select on public.support_tickets for select to authenticated using (user_id = auth.uid());
create policy tickets_own_insert on public.support_tickets for insert to authenticated with check (user_id = auth.uid());
grant select, insert on public.support_tickets to authenticated;

create policy ticket_events_own_select on public.support_ticket_events for select to authenticated
  using (not internal and exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));
create policy ticket_events_own_insert on public.support_ticket_events for insert to authenticated
  with check (author_type = 'user' and not internal
              and exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = auth.uid()
                          and t.status not in ('closed')));
grant select, insert on public.support_ticket_events to authenticated;

-- App users: give and withdraw support access to their own account.
create policy grants_own_select on public.support_access_grants for select to authenticated using (user_id = auth.uid());
create policy grants_own_insert on public.support_access_grants for insert to authenticated with check (user_id = auth.uid());
create policy grants_own_revoke on public.support_access_grants for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert on public.support_access_grants to authenticated;
grant update (revoked_at) on public.support_access_grants to authenticated;

-- App users: request deletion and see their own requests.
create policy deletion_own_select on public.account_deletion_requests for select to authenticated using (user_id = auth.uid());
create policy deletion_own_insert on public.account_deletion_requests for insert to authenticated with check (user_id = auth.uid());
grant select, insert on public.account_deletion_requests to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- =============================================================================================
-- 7. App-facing RPCs (for the mobile app to adopt; safe to ignore until then)
-- =============================================================================================

-- Feature flags, public settings, default categories and published content. No user data.
create or replace function public.get_app_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'generated_at', now(),
    'features', (select coalesce(jsonb_agg(jsonb_build_object(
        'key', f.key, 'name', f.name, 'route', f.route, 'enabled', f.enabled, 'plans', to_jsonb(f.plans),
        'maintenance', f.maintenance, 'maintenance_message', f.maintenance_message,
        'min_app_version', f.min_app_version, 'sort_order', f.sort_order) order by f.sort_order), '[]'::jsonb)
      from public.app_features f),
    'settings', (select coalesce(jsonb_object_agg(s.key, s.value), '{}'::jsonb) from public.app_settings s where s.is_public),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object(
        'domain', c.domain, 'key', c.key, 'name', c.name, 'icon', c.icon, 'color', c.color, 'sort_order', c.sort_order)
        order by c.domain, c.sort_order), '[]'::jsonb)
      from public.default_categories c where c.active),
    'content', (select coalesce(jsonb_agg(jsonb_build_object(
        'kind', a.kind, 'slug', a.slug, 'title', a.title, 'body', a.body, 'plans', to_jsonb(a.plans), 'sort_order', a.sort_order)
        order by a.kind, a.sort_order), '[]'::jsonb)
      from public.app_content a where a.status = 'published')
  );
$$;
revoke execute on function public.get_app_config() from public;
grant execute on function public.get_app_config() to anon, authenticated;

-- Called by the app at start-up / resume: records the device's app version and today's activity.
create or replace function public.app_heartbeat(p_install_id text, p_platform text, p_os_version text, p_device_model text, p_app_version text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_platform not in ('android', 'ios', 'web') or char_length(coalesce(p_install_id, '')) not between 8 and 64 then
    raise exception 'invalid device' using errcode = '22023';
  end if;
  insert into public.user_devices (user_id, install_id, platform, os_version, device_model, app_version)
  values (uid, p_install_id, p_platform, left(coalesce(p_os_version, ''), 40), left(coalesce(p_device_model, ''), 80), left(coalesce(p_app_version, ''), 20))
  on conflict (user_id, install_id) do update
    set platform = excluded.platform, os_version = excluded.os_version, device_model = excluded.device_model,
        app_version = excluded.app_version, last_seen_at = now();
  insert into public.user_activity_days (user_id, day) values (uid, (now() at time zone 'Asia/Kolkata')::date)
  on conflict do nothing;
end;
$$;
revoke execute on function public.app_heartbeat(text, text, text, text, text) from public, anon;
grant execute on function public.app_heartbeat(text, text, text, text, text) to authenticated;

-- Saves the signed-in user's Home layout (one row per user). Runs as the caller, so RLS applies.
-- Idempotent, so the app may queue it while offline.
create or replace function public.save_dashboard_prefs(p_hidden text[], p_order text[])
returns void language sql security invoker set search_path = '' as $$
  insert into public.user_dashboard_prefs (user_id, hidden, item_order)
  values (auth.uid(), coalesce(p_hidden, '{}'), coalesce(p_order, '{}'))
  on conflict (user_id) do update set hidden = excluded.hidden, item_order = excluded.item_order;
$$;
revoke execute on function public.save_dashboard_prefs(text[], text[]) from public, anon;
grant execute on function public.save_dashboard_prefs(text[], text[]) to authenticated;

-- =============================================================================================
-- 8. Admin functions (service_role only; called by the admin-api Edge Function)
-- =============================================================================================

-- One write path for admin changes: the row change and its audit record commit together.
-- Only the listed tables can be changed; secret columns are removed from the audit and the result.
create or replace function public.admin_mutate(p_op text, p_table text, p_key text, p_row jsonb, p_audit jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  key_col text;
  before_row jsonb;
  after_row jsonb;
  cols text;
  excl text;
begin
  key_col := case p_table
    when 'app_features' then 'key'
    when 'app_settings' then 'key'
    when 'default_categories' then 'id'
    when 'app_content' then 'id'
    when 'admin_notification_templates' then 'id'
    when 'support_tickets' then 'id'
    when 'account_deletion_requests' then 'id'
    when 'user_account_status' then 'user_id'
    when 'admin_accounts' then 'id'
    when 'profiles' then 'id'
    else null end;
  if key_col is null then
    raise exception 'table % cannot be changed from the admin console', p_table using errcode = '42501';
  end if;
  if p_op not in ('insert', 'update', 'upsert', 'delete') then
    raise exception 'unknown operation %', p_op using errcode = '22023';
  end if;
  if p_table = 'profiles' and exists (select 1 from jsonb_object_keys(coalesce(p_row, '{}'::jsonb)) k where k <> 'plan') then
    raise exception 'only the plan of a profile can be changed' using errcode = '42501';
  end if;

  if p_key is not null then
    execute format('select to_jsonb(t) from public.%I t where t.%I::text = $1', p_table, key_col) into before_row using p_key;
  end if;

  if p_op in ('insert', 'upsert', 'update') then
    select string_agg(format('%I', k), ', '), string_agg(format('excluded.%I', k), ', ')
      into cols, excl from jsonb_object_keys(p_row) k;
    if cols is null then
      raise exception 'nothing to change' using errcode = '22023';
    end if;
  end if;

  if p_op = 'insert' then
    execute format('insert into public.%I as t (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning to_jsonb(t)',
                   p_table, cols, cols, p_table) into after_row using p_row;
  elsif p_op = 'upsert' then
    execute format('insert into public.%I as t (%s) select %s from jsonb_populate_record(null::public.%I, $1) '
                   'on conflict (%I) do update set (%s) = row(%s) returning to_jsonb(t)',
                   p_table, cols, cols, p_table, key_col, cols, excl) into after_row using p_row;
  elsif p_op = 'update' then
    if before_row is null then
      raise exception 'record not found' using errcode = 'P0002';
    end if;
    execute format('update public.%I as t set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) '
                   'where t.%I::text = $2 returning to_jsonb(t)',
                   p_table, cols, cols, p_table, key_col) into after_row using p_row, p_key;
  else
    if before_row is null then
      raise exception 'record not found' using errcode = 'P0002';
    end if;
    execute format('delete from public.%I t where t.%I::text = $1', p_table, key_col) using p_key;
  end if;

  perform public.admin_audit_write(p_audit || jsonb_build_object(
    'entity_type', coalesce(p_audit ->> 'entity_type', p_table),
    'entity_id', coalesce(p_audit ->> 'entity_id', p_key, after_row ->> key_col),
    'before', before_row,
    'after', after_row));
  return public.admin_redact(coalesce(after_row, before_row));
end;
$$;

-- Activity signal per user and day: the app heartbeat plus sign-ins already recorded today.
create or replace function public.admin_activity(p_since date)
returns table (user_id uuid, day date)
language sql stable security definer set search_path = '' as $$
  select a.user_id, a.day from public.user_activity_days a where a.day >= p_since
  union
  select e.user_id, (e.at at time zone 'Asia/Kolkata')::date from public.auth_events e
   where e.user_id is not null and e.event in ('signed_in', 'otp_verified') and e.at >= p_since
  union
  select au.id, (au.last_sign_in_at at time zone 'Asia/Kolkata')::date from auth.users au
   where au.last_sign_in_at >= p_since
  union
  select l.user_id, (l.created_at at time zone 'Asia/Kolkata')::date from public.audit_logs l
   where l.user_id is not null and l.created_at >= p_since;
$$;

create or replace function public.admin_system_health()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  jobs jsonb := '[]'::jsonb;
begin
  begin
    select coalesce(jsonb_agg(x order by x ->> 'name'), '[]'::jsonb) into jobs from (
      select jsonb_build_object(
        'name', j.jobname, 'schedule', j.schedule, 'active', j.active,
        'last_status', r.status, 'last_run', r.start_time, 'last_message', left(r.return_message, 160)) as x
      from cron.job j
      left join lateral (select d.status, d.start_time, d.return_message from cron.job_run_details d
                          where d.jobid = j.jobid order by d.start_time desc limit 1) r on true
    ) s;
  exception when others then
    jobs := '[]'::jsonb;
  end;
  return jsonb_build_object(
    'checked_at', now(),
    'database', jsonb_build_object('ok', true, 'size_bytes', pg_database_size(current_database())),
    'jobs', jobs,
    'ai_24h', (select coalesce(jsonb_object_agg(outcome, n), '{}'::jsonb) from (
        select outcome, count(*) n from public.ai_processing_logs where created_at > now() - interval '24 hours' group by outcome) a),
    'mailboxes', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (
        select status, count(*) n from public.connected_accounts where deleted_at is null group by status) m),
    'user_auth_failures_24h', (select count(*) from public.auth_events where at > now() - interval '24 hours' and event in ('sign_in_failed', 'otp_failed')),
    'admin_login_failures_24h', (select count(*) from public.admin_audit_logs where at > now() - interval '24 hours' and action = 'auth.login_failed'),
    'notifications_24h', (select count(*) from public.notifications where sent_at > now() - interval '24 hours'),
    'pending_deletions', (select count(*) from public.account_deletion_requests where status in ('pending', 'approved')),
    'urgent_tickets', (select count(*) from public.support_tickets where priority = 'urgent' and status not in ('resolved', 'closed'))
  );
end;
$$;

create or replace function public.admin_dashboard()
returns jsonb language sql stable security definer set search_path = '' as $$
  with u as (
    select au.id, au.created_at, coalesce(s.status, 'active') as status
    from auth.users au left join public.user_account_status s on s.user_id = au.id
    where au.deleted_at is null
  ),
  act as (select * from public.admin_activity(current_date - 60)),
  last_act as (select user_id, max(day) as day from act group by user_id),
  dev as (
    select distinct on (d.user_id) d.user_id, d.app_version, d.platform, d.os_version, d.device_model
    from public.user_devices d where d.last_seen_at > now() - interval '90 days'
    order by d.user_id, d.last_seen_at desc
  )
  select jsonb_build_object(
    'generated_at', now(),
    'users', jsonb_build_object(
      'total', (select count(*) from u),
      'active', (select count(*) from u join last_act l on l.user_id = u.id where u.status = 'active' and l.day > current_date - 30),
      'inactive', (select count(*) from u left join last_act l on l.user_id = u.id where u.status <> 'active' or l.day is null or l.day <= current_date - 30),
      'deactivated', (select count(*) from u where status = 'deactivated'),
      'blocked', (select count(*) from u where status = 'blocked'),
      'new_today', (select count(*) from u where created_at >= date_trunc('day', now())),
      'new_7d', (select count(*) from u where created_at > now() - interval '7 days'),
      'new_30d', (select count(*) from u where created_at > now() - interval '30 days'),
      'dau', (select count(distinct user_id) from act where day = (now() at time zone 'Asia/Kolkata')::date),
      'mau', (select count(distinct user_id) from act where day > current_date - 30)
    ),
    'signups', (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'count', (select count(*) from u where u.created_at::date = g.day)) order by g.day), '[]'::jsonb)
                from (select gs::date as day from generate_series(current_date - 29, current_date, interval '1 day') gs) g),
    'dau_series', (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'count', (select count(distinct a.user_id) from act a where a.day = g.day)) order by g.day), '[]'::jsonb)
                   from (select gs::date as day from generate_series(current_date - 29, current_date, interval '1 day') gs) g),
    'app_versions', (select coalesce(jsonb_agg(jsonb_build_object('version', v, 'users', n) order by n desc), '[]'::jsonb)
                     from (select coalesce(nullif(app_version, ''), 'unknown') v, count(*) n from dev group by 1) x),
    'platforms', (select coalesce(jsonb_agg(jsonb_build_object('platform', p, 'users', n) order by n desc), '[]'::jsonb)
                  from (select platform p, count(*) n from dev group by 1) x),
    'os_versions', (select coalesce(jsonb_agg(jsonb_build_object('os', o, 'users', n) order by n desc), '[]'::jsonb)
                    from (select coalesce(nullif(os_version, ''), 'unknown') o, count(*) n from dev group by 1 order by 2 desc limit 8) x),
    'device_models', (select coalesce(jsonb_agg(jsonb_build_object('model', m, 'users', n) order by n desc), '[]'::jsonb)
                      from (select coalesce(nullif(device_model, ''), 'unknown') m, count(*) n from dev group by 1 order by 2 desc limit 8) x),
    'push_devices', (select count(*) from public.device_tokens),
    'support', jsonb_build_object(
      'open', (select count(*) from public.support_tickets where status = 'open'),
      'in_progress', (select count(*) from public.support_tickets where status = 'in_progress'),
      'waiting_user', (select count(*) from public.support_tickets where status = 'waiting_user'),
      'urgent', (select count(*) from public.support_tickets where priority = 'urgent' and status not in ('resolved', 'closed')),
      'resolved_7d', (select count(*) from public.support_tickets where resolved_at > now() - interval '7 days')
    ),
    'deletion_requests_pending', (select count(*) from public.account_deletion_requests where status = 'pending'),
    'health', public.admin_system_health()
  );
$$;

-- Paged, filtered user list. Metadata only.
create or replace function public.admin_users_page(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := nullif(trim(coalesce(p ->> 'q', '')), '');
  pattern text;
  lim int := least(greatest(coalesce((p ->> 'limit')::int, 25), 1), 100);
  off int := greatest(coalesce((p ->> 'offset')::int, 0), 0);
  result jsonb;
begin
  if q is not null then
    pattern := '%' || replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  with act as (select user_id, max(day) as last_day from public.admin_activity(current_date - 365) group by user_id),
  base as (
    select au.id, coalesce(au.email::text, '') as email, au.phone::text as phone, coalesce(pr.full_name, '') as full_name,
           coalesce(pr.plan, 'free') as plan, au.created_at, au.last_sign_in_at,
           (au.email_confirmed_at is not null or au.phone_confirmed_at is not null) as verified,
           case when au.raw_app_meta_data ->> 'provider' = 'google' then 'google'
                when coalesce(au.email, '') = '' and au.phone is not null then 'phone' else 'email' end as method,
           coalesce(s.status, 'active') as status, a.last_day as last_active,
           (select d.app_version from public.user_devices d where d.user_id = au.id order by d.last_seen_at desc limit 1) as app_version
    from auth.users au
    left join public.profiles pr on pr.id = au.id
    left join public.user_account_status s on s.user_id = au.id
    left join act a on a.user_id = au.id
    where au.deleted_at is null
  ),
  filtered as (
    select * from base b
    where (pattern is null or lower(b.email) like pattern or lower(b.full_name) like pattern
           or coalesce(b.phone, '') like pattern or b.id::text = q)
      and (coalesce(p ->> 'status', '') = '' or b.status = p ->> 'status')
      and (coalesce(p ->> 'plan', '') = '' or b.plan = p ->> 'plan')
      and (coalesce(p ->> 'method', '') = '' or b.method = p ->> 'method')
      and (coalesce(p ->> 'verified', '') = '' or b.verified = (p ->> 'verified')::boolean)
      and (coalesce(p ->> 'activity', '') = ''
           or (p ->> 'activity' = 'active' and b.last_active > current_date - 30)
           or (p ->> 'activity' = 'inactive' and (b.last_active is null or b.last_active <= current_date - 30)))
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'rows', coalesce((select jsonb_agg(to_jsonb(r)) from (
      select * from filtered f
      order by
        case when p ->> 'sort' = 'oldest' then f.created_at end asc,
        case when p ->> 'sort' = 'last_active' then f.last_active end desc nulls last,
        case when p ->> 'sort' = 'name' then lower(f.full_name) end asc,
        f.created_at desc
      limit lim offset off) r), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- One user's profile. Record counts only when p_counts (admins, or support with a user grant).
create or replace function public.admin_user_detail(p_user uuid, p_counts boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when au.id is null then null else jsonb_build_object(
    'id', au.id,
    'email', coalesce(au.email::text, ''),
    'phone', au.phone::text,
    'full_name', coalesce(pr.full_name, ''),
    'plan', coalesce(pr.plan, 'free'),
    'locale', pr.locale,
    'timezone', pr.timezone,
    'created_at', au.created_at,
    'last_sign_in_at', au.last_sign_in_at,
    'email_verified', au.email_confirmed_at is not null,
    'phone_verified', au.phone_confirmed_at is not null,
    'banned_until', au.banned_until,
    'providers', coalesce(au.raw_app_meta_data -> 'providers', '[]'::jsonb),
    'status', coalesce(to_jsonb(s) - 'user_id', jsonb_build_object('status', 'active')),
    'last_active', (select max(day) from public.admin_activity(current_date - 365) a where a.user_id = au.id),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('platform', d.platform, 'os_version', d.os_version, 'device_model', d.device_model,
                    'app_version', d.app_version, 'first_seen_at', d.first_seen_at, 'last_seen_at', d.last_seen_at) order by d.last_seen_at desc)
                  from public.user_devices d where d.user_id = au.id), '[]'::jsonb),
    'push_devices', (select count(*) from public.device_tokens t where t.user_id = au.id),
    'mailboxes', coalesce((select jsonb_agg(jsonb_build_object('provider', c.provider, 'status', c.status, 'last_synced_at', c.last_synced_at))
                  from public.connected_accounts c where c.user_id = au.id and c.deleted_at is null), '[]'::jsonb),
    'consents', coalesce((select jsonb_agg(distinct c.consent_type) from public.consents c
                  where c.user_id = au.id and c.deleted_at is null and c.granted and c.revoked_at is null), '[]'::jsonb),
    'support_access', (select jsonb_build_object('granted_at', g.granted_at, 'expires_at', g.expires_at, 'ticket_id', g.ticket_id)
                  from public.support_access_grants g where g.user_id = au.id and g.revoked_at is null and g.expires_at > now()
                  order by g.expires_at desc limit 1),
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'number', t.number, 'subject', t.subject, 'status', t.status,
                    'priority', t.priority, 'created_at', t.created_at) order by t.created_at desc)
                  from public.support_tickets t where t.user_id = au.id), '[]'::jsonb),
    'deletion_requests', coalesce((select jsonb_agg(to_jsonb(r) order by r.requested_at desc)
                  from public.account_deletion_requests r where r.user_id = au.id), '[]'::jsonb),
    'counts', case when p_counts then jsonb_build_object(
        'transactions', (select count(*) from public.transactions x where x.user_id = au.id and x.deleted_at is null),
        'bank_accounts', (select count(*) from public.bank_accounts x where x.user_id = au.id and x.deleted_at is null),
        'bills', (select count(*) from public.bills x where x.user_id = au.id and x.deleted_at is null),
        'chit_funds', (select count(*) from public.chit_funds x where x.user_id = au.id and x.deleted_at is null),
        'lent', (select count(*) from public.lending_records x where x.user_id = au.id and x.deleted_at is null and x.kind = 'lent'),
        'borrowed', (select count(*) from public.lending_records x where x.user_id = au.id and x.deleted_at is null and x.kind = 'borrowed'),
        'interest_accounts', (select count(*) from public.interest_accounts x where x.user_id = au.id and x.deleted_at is null),
        'calendar_events', (select count(*) from public.calendar_events x where x.user_id = au.id and x.deleted_at is null),
        'notes', (select count(*) from public.notes x where x.user_id = au.id and x.deleted_at is null),
        'trips', (select count(*) from public.trips x where x.created_by = au.id and x.deleted_at is null),
        'warranties', (select count(*) from public.warranty_products x where x.user_id = au.id and x.deleted_at is null),
        'vault_documents', (select count(*) from public.vault_documents x where x.user_id = au.id and x.deleted_at is null),
        'documents', (select count(*) from public.documents x where x.user_id = au.id and x.deleted_at is null),
        'messages', (select count(*) from public.messages x where x.user_id = au.id and x.deleted_at is null),
        'ai_errors_7d', (select count(*) from public.ai_processing_logs x where x.user_id = au.id and x.outcome <> 'ok' and x.created_at > now() - interval '7 days')
      ) else null end
  ) end
  from (select p_user as id) k
  left join auth.users au on au.id = k.id
  left join public.profiles pr on pr.id = au.id
  left join public.user_account_status s on s.user_id = au.id;
$$;

create or replace function public.admin_login_history(p_user uuid, p_limit int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(e) order by e.at desc), '[]'::jsonb) from (
    select at, event, channel, detail, ip, user_agent from public.auth_events
    where user_id = p_user order by at desc limit least(greatest(p_limit, 1), 500)
  ) e;
$$;

create or replace function public.admin_support_access_active(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.support_access_grants g
                 where g.user_id = p_user and g.revoked_at is null and g.expires_at > now());
$$;

-- Analytics over a date range. Counts of users and records only: no amounts.
create or replace function public.admin_analytics(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  f date := least(p_from, p_to);
  t date := greatest(p_from, p_to);
  result jsonb;
begin
  if t - f > 366 then
    f := t - 366;
  end if;
  with days as (select gs::date as day from generate_series(f, t, interval '1 day') gs),
  act as (select * from public.admin_activity(f - 30) where day <= t),
  usage(feature, users, records) as (
    select 'money', count(distinct user_id), count(*) from public.transactions where source = 'manual' and created_at::date between f and t
    union all select 'chits', count(distinct user_id), count(*) from public.chit_funds where created_at::date between f and t
    union all select 'lending', count(distinct user_id), count(*) from public.lending_records where created_at::date between f and t
    union all select 'bank_interest', count(distinct user_id), count(*) from public.interest_accounts where created_at::date between f and t
    union all select 'calendar', count(distinct user_id), count(*) from public.calendar_events where created_at::date between f and t
    union all select 'notes', count(distinct user_id), count(*) from public.notes where created_at::date between f and t
    union all select 'messages', count(distinct user_id), count(*) from public.messages where created_at::date between f and t
    union all select 'bills', count(distinct user_id), count(*) from public.bills where created_at::date between f and t
    union all select 'policies', count(distinct user_id), count(*) from public.insurance_policies where created_at::date between f and t
    union all select 'trips', count(distinct created_by), count(*) from public.trips where created_at::date between f and t
    union all select 'warranties', count(distinct user_id), count(*) from public.warranty_products where created_at::date between f and t
    union all select 'vault', count(distinct user_id), count(*) from public.vault_documents where created_at::date between f and t
    union all select 'documents', count(distinct user_id), count(*) from public.documents where created_at::date between f and t
    union all select 'assistant', count(distinct user_id), count(*) from public.ai_processing_logs where task = 'financial-assistant' and created_at::date between f and t
  ),
  dev as (
    select distinct on (d.user_id) d.user_id, d.app_version, d.platform, d.os_version, d.device_model
    from public.user_devices d where d.last_seen_at::date between f and t
    order by d.user_id, d.last_seen_at desc
  ),
  tk as (select * from public.support_tickets where created_at::date between f and t)
  select jsonb_build_object(
    'from', f, 'to', t,
    'registrations', (select jsonb_agg(jsonb_build_object('day', d.day,
        'count', (select count(*) from auth.users au where au.created_at::date = d.day and au.deleted_at is null)) order by d.day) from days d),
    'active', (select jsonb_agg(jsonb_build_object('day', d.day,
        'dau', (select count(distinct a.user_id) from act a where a.day = d.day),
        'wau', (select count(distinct a.user_id) from act a where a.day between d.day - 6 and d.day),
        'mau', (select count(distinct a.user_id) from act a where a.day between d.day - 29 and d.day)) order by d.day) from days d),
    'feature_usage', (select coalesce(jsonb_agg(jsonb_build_object('feature', feature, 'users', users, 'records', records) order by users desc), '[]'::jsonb) from usage),
    'app_versions', (select coalesce(jsonb_agg(jsonb_build_object('version', v, 'users', n) order by n desc), '[]'::jsonb)
                     from (select coalesce(nullif(app_version, ''), 'unknown') v, count(*) n from dev group by 1) x),
    'platforms', (select coalesce(jsonb_agg(jsonb_build_object('platform', p, 'users', n) order by n desc), '[]'::jsonb)
                  from (select platform p, count(*) n from dev group by 1) x),
    'os_versions', (select coalesce(jsonb_agg(jsonb_build_object('os', o, 'users', n) order by n desc), '[]'::jsonb)
                    from (select coalesce(nullif(os_version, ''), 'unknown') o, count(*) n from dev group by 1 order by 2 desc limit 10) x),
    'device_models', (select coalesce(jsonb_agg(jsonb_build_object('model', m, 'users', n) order by n desc), '[]'::jsonb)
                      from (select coalesce(nullif(device_model, ''), 'unknown') m, count(*) n from dev group by 1 order by 2 desc limit 10) x),
    'support', jsonb_build_object(
      'created', (select count(*) from tk),
      'by_day', (select jsonb_agg(jsonb_build_object('day', d.day, 'count', (select count(*) from tk where tk.created_at::date = d.day)) order by d.day) from days d),
      'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from tk group by 1) x),
      'by_category', (select coalesce(jsonb_object_agg(category, n), '{}'::jsonb) from (select category, count(*) n from tk group by 1) x),
      'by_priority', (select coalesce(jsonb_object_agg(priority, n), '{}'::jsonb) from (select priority, count(*) n from tk group by 1) x),
      'avg_resolution_hours', (select round(avg(extract(epoch from resolved_at - created_at) / 3600)::numeric, 1) from tk where resolved_at is not null)
    ),
    'notifications', jsonb_build_object(
      'broadcasts', (select count(*) from public.admin_broadcasts b where b.created_at::date between f and t),
      'recipients', (select coalesce(sum(b.recipients), 0) from public.admin_broadcasts b where b.created_at::date between f and t)
    )
  ) into result;
  return result;
end;
$$;

-- Users matched by a notification audience. Blocked and deactivated accounts are never included.
--   {"type":"all"} | {"type":"plan","plans":["premium"]} | {"type":"users","ids":[...]} |
--   {"type":"inactive","days":30} | {"type":"active","days":7} | {"type":"new","days":14} |
--   {"type":"app_version_below","version":"1.2.0"}
create or replace function public.admin_audience(p jsonb)
returns table (user_id uuid) language sql stable security definer set search_path = '' as $$
  with eligible as (
    select pr.id, pr.plan, pr.created_at from public.profiles pr
    join auth.users au on au.id = pr.id and au.deleted_at is null
    left join public.user_account_status s on s.user_id = pr.id
    where coalesce(s.status, 'active') = 'active'
  ),
  act as (select a.user_id, max(a.day) as last_day from public.admin_activity(current_date - 400) a group by a.user_id)
  select e.id from eligible e left join act on act.user_id = e.id
  where case p ->> 'type'
    when 'all' then true
    when 'plan' then e.plan in (select jsonb_array_elements_text(p -> 'plans'))
    when 'users' then e.id::text in (select jsonb_array_elements_text(p -> 'ids'))
    when 'inactive' then act.last_day is null or act.last_day < current_date - coalesce((p ->> 'days')::int, 30)
    when 'active' then act.last_day >= current_date - coalesce((p ->> 'days')::int, 7)
    when 'new' then e.created_at > now() - make_interval(days => coalesce((p ->> 'days')::int, 14))
    when 'app_version_below' then exists (
      select 1 from public.user_devices d where d.user_id = e.id
        and public.semver_parts(d.app_version) < public.semver_parts(p ->> 'version')
        and d.last_seen_at = (select max(d2.last_seen_at) from public.user_devices d2 where d2.user_id = e.id))
    else false end;
$$;

create or replace function public.admin_audience_count(p jsonb)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.admin_audience(p);
$$;

-- Creates the broadcast, delivers it to every matched user's in-app inbox and audits it, atomically.
create or replace function public.admin_send_broadcast(p jsonb, p_audit jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b public.admin_broadcasts;
  n int;
begin
  insert into public.admin_broadcasts (kind, title, body, link, audience, template_id, created_by)
  values (p ->> 'kind', p ->> 'title', coalesce(p ->> 'body', ''), nullif(p ->> 'link', ''), p -> 'audience',
          nullif(p ->> 'template_id', '')::uuid, (p_audit ->> 'admin_id')::uuid)
  returning * into b;

  insert into public.notifications (user_id, channel, title, body, link, broadcast_id)
  select a.user_id, 'in_app', b.title, b.body, b.link, b.id from public.admin_audience(b.audience) a;
  get diagnostics n = row_count;

  update public.admin_broadcasts set recipients = n where id = b.id;
  perform public.admin_audit_write(p_audit || jsonb_build_object(
    'action', 'notification.publish', 'entity_type', 'admin_broadcasts', 'entity_id', b.id::text,
    'after', to_jsonb(b) || jsonb_build_object('recipients', n)));
  return jsonb_build_object('id', b.id, 'recipients', n);
end;
$$;

create or replace function public.admin_broadcast_history(p_limit int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) from (
    select b.*, a.email as created_by_email,
           (select count(*) from public.notifications nn where nn.broadcast_id = b.id and nn.read_at is not null) as opened
    from public.admin_broadcasts b left join public.admin_accounts a on a.id = b.created_by
    order by b.created_at desc limit least(greatest(p_limit, 1), 200)
  ) x;
$$;

create or replace function public.admin_audit_search(p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  lim int := least(greatest(coalesce((p ->> 'limit')::int, 50), 1), 200);
  off int := greatest(coalesce((p ->> 'offset')::int, 0), 0);
  result jsonb;
begin
  with f as (
    select * from public.admin_audit_logs l
    where (coalesce(p ->> 'admin_id', '') = '' or l.admin_id::text = p ->> 'admin_id')
      and (coalesce(p ->> 'action', '') = '' or l.action like (p ->> 'action') || '%')
      and (coalesce(p ->> 'entity_type', '') = '' or l.entity_type = p ->> 'entity_type')
      and (coalesce(p ->> 'entity_id', '') = '' or l.entity_id = p ->> 'entity_id')
      and (coalesce(p ->> 'from', '') = '' or l.at >= (p ->> 'from')::date)
      and (coalesce(p ->> 'to', '') = '' or l.at < (p ->> 'to')::date + 1)
  )
  select jsonb_build_object(
    'total', (select count(*) from f),
    'rows', coalesce((select jsonb_agg(to_jsonb(r) order by r.seq desc) from (select * from f order by seq desc limit lim offset off) r), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- Recomputes the hash chain. Any edit, deletion or insertion in the middle breaks it.
create or replace function public.admin_audit_verify()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.admin_audit_logs;
  prev text := null;
  prev_seq bigint := null;
  checked bigint := 0;
begin
  for r in select * from public.admin_audit_logs order by seq loop
    if (prev is not null and (r.prev_hash <> prev or r.seq <> prev_seq + 1)) or public.admin_audit_row_hash(r) <> r.hash then
      return jsonb_build_object('ok', false, 'checked', checked, 'first_bad_seq', r.seq);
    end if;
    prev := r.hash;
    prev_seq := r.seq;
    checked := checked + 1;
  end loop;
  return jsonb_build_object('ok', true, 'checked', checked, 'first_bad_seq', null);
end;
$$;

-- Housekeeping for admin data. Audit rows are kept two years.
create or replace function public.admin_retention()
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.admin_sessions where expires_at < now() - interval '30 days' or revoked_at < now() - interval '30 days';
  delete from public.admin_tokens where expires_at < now() - interval '30 days';
  delete from public.user_activity_days where day < current_date - 400;
  delete from public.user_devices where last_seen_at < now() - interval '1 year';
  delete from public.account_deletion_requests where status in ('completed', 'rejected', 'cancelled') and requested_at < now() - interval '2 years';
  perform set_config('nexora.audit_retention', 'on', true);
  delete from public.admin_audit_logs where at < now() - interval '2 years';
  perform set_config('nexora.audit_retention', 'off', true);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_audit_write(jsonb)', 'admin_mutate(text, text, text, jsonb, jsonb)', 'admin_activity(date)', 'admin_system_health()',
    'admin_dashboard()', 'admin_users_page(jsonb)', 'admin_user_detail(uuid, boolean)', 'admin_login_history(uuid, int)',
    'admin_support_access_active(uuid)', 'admin_analytics(date, date)', 'admin_audience(jsonb)', 'admin_audience_count(jsonb)', 'admin_send_broadcast(jsonb, jsonb)',
    'admin_broadcast_history(int)', 'admin_audit_search(jsonb)', 'admin_audit_verify()', 'admin_retention()',
    'admin_audit_row_hash(public.admin_audit_logs)', 'admin_audit_chain()', 'admin_audit_immutable()', 'default_categories_mirror()'
  ]
  loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'admin_audit_write(jsonb)', 'admin_mutate(text, text, text, jsonb, jsonb)', 'admin_dashboard()', 'admin_users_page(jsonb)',
    'admin_user_detail(uuid, boolean)', 'admin_login_history(uuid, int)', 'admin_support_access_active(uuid)', 'admin_system_health()',
    'admin_analytics(date, date)', 'admin_audience_count(jsonb)', 'admin_send_broadcast(jsonb, jsonb)', 'admin_broadcast_history(int)',
    'admin_audit_search(jsonb)', 'admin_audit_verify()'
  ]
  loop
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

select cron.schedule('nexora-admin-retention', '0 21 * * *', $$ select public.admin_retention() $$); -- 02:30 IST

-- =============================================================================================
-- 9. First Super Admin (run once, by the operator, in the SQL editor; never from the app)
-- =============================================================================================
-- Creates an invited super admin and returns a one-time invite token valid for 24 hours. Open
-- <console>/invite#<token> to set the password and enrol two-factor authentication. Refuses to
-- run while an active super admin exists, so it cannot be used to take over a live console.
create or replace function public.admin_bootstrap_invite(p_email text, p_full_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  token text := encode(extensions.gen_random_bytes(32), 'hex');
  aid uuid;
begin
  if exists (select 1 from public.admin_accounts where role = 'super_admin' and status = 'active') then
    raise exception 'an active super admin already exists; invite new admins from the console' using errcode = '42501';
  end if;
  insert into public.admin_accounts (email, full_name, role, status)
  values (lower(trim(p_email)), left(trim(p_full_name), 80), 'super_admin', 'invited')
  on conflict (email) do update set role = 'super_admin', status = 'invited'
  returning id into aid;
  update public.admin_tokens set used_at = now() where admin_id = aid and used_at is null;
  insert into public.admin_tokens (admin_id, purpose, token_hash, expires_at)
  values (aid, 'invite', encode(extensions.digest(token, 'sha256'), 'hex'), now() + interval '24 hours');
  perform public.admin_audit_write(jsonb_build_object('action', 'admin.bootstrap_invite', 'entity_type', 'admin_accounts',
    'entity_id', aid::text, 'metadata', jsonb_build_object('email', lower(trim(p_email)), 'by', current_user)));
  return token;
end;
$$;
revoke execute on function public.admin_bootstrap_invite(text, text) from public, anon, authenticated, service_role;
