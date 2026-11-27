-- Nexora · 0002 · core schema
-- Conventions:
--   * uuid primary keys, user_id defaults to auth.uid() so clients never send it
--   * money is bigint paise (₹1 = 100) to avoid rounding errors
--   * deleted_at = soft delete; reads filter it out
--   * only the last 4 digits of any account/card/policy number are stored

-- user_settings ---------------------------------------------------------------
create table public.user_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references public.profiles (id) on delete cascade,
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  biometric_required boolean not null default false,
  ai_enabled boolean not null default true,
  reminder_lead_days int[] not null default '{3,0}',
  quiet_hours_start text check (quiet_hours_start ~ '^\d{2}:\d{2}$'),
  quiet_hours_end text check (quiet_hours_end ~ '^\d{2}:\d{2}$'),
  snippet_retention_days int not null default 180 check (snippet_retention_days between 30 and 365),
  screen_privacy boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- consents (append-only history of what the user agreed to) -------------------
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  consent_type text not null check (consent_type in ('terms', 'privacy', 'ai_processing', 'email_access', 'sms_access')),
  version text not null,
  granted boolean not null,
  granted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index consents_user_type on public.consents (user_id, consent_type);

-- connected accounts ------------------------------------------------------------
create table public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  provider text not null check (provider in ('gmail', 'outlook', 'sms_device')),
  display_label text not null,
  external_account_id text not null,
  status text not null default 'active' check (status in ('active', 'needs_reauth', 'disconnected', 'error')),
  last_synced_at timestamptz,
  sync_cursor text,
  scopes text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, provider, external_account_id)
);

-- Secret part: refresh token lives in Supabase Vault; only its id is stored here.
-- No client access at all (see RLS migration).
create table public.connected_email_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  connected_account_id uuid not null unique references public.connected_accounts (id) on delete cascade,
  email_address text not null,
  vault_secret_id uuid not null,
  token_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Single-use OAuth state + PKCE verifier, valid 10 minutes.
create table public.oauth_states (
  state text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null check (provider in ('gmail', 'outlook')),
  code_verifier text not null,
  expires_at timestamptz not null default now() + interval '10 minutes'
);

-- messages ----------------------------------------------------------------------
create table public.message_categories (
  slug text primary key,
  label text not null,
  icon text not null,
  sort_order int not null
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  connected_account_id uuid references public.connected_accounts (id) on delete set null,
  channel text not null check (channel in ('email', 'sms', 'shared')),
  external_id text not null,
  sender text not null,
  subject text not null default '',
  snippet text not null default '' check (char_length(snippet) <= 500),
  received_at timestamptz not null,
  category text not null default 'uncategorized' references public.message_categories (slug),
  category_source text not null default 'rule' check (category_source in ('rule', 'ai', 'user')),
  confidence numeric(4, 3) check (confidence between 0 and 1),
  is_important boolean not null default false,
  is_read boolean not null default false,
  is_archived boolean not null default false,
  body_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, channel, external_id)
);
create index messages_user_cat_time on public.messages (user_id, category, received_at desc) where deleted_at is null;
create index messages_search on public.messages using gin ((sender || ' ' || subject) extensions.gin_trgm_ops);

-- OTPs are kept apart so they can be hard-deleted on a strict 48-hour clock.
create table public.otp_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms', 'shared')),
  sender text not null,
  code text not null check (code ~ '^\d{4,8}$'),
  received_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (expires_at <= received_at + interval '48 hours')
);
create index otp_codes_expiry on public.otp_codes (expires_at);

-- banking -----------------------------------------------------------------------
create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  bank_name text not null check (char_length(bank_name) <= 60),
  account_type text not null check (account_type in ('savings', 'current', 'credit_card', 'wallet', 'cash')),
  last4 text not null check (last4 ~ '^\d{4}$'),
  nickname text,
  is_own boolean not null default true,
  credit_limit bigint check (credit_limit >= 0),
  opening_balance bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, bank_name, last4)
);

create table public.transaction_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references public.profiles (id) on delete cascade, -- null = system category
  name text not null,
  kind text not null check (kind in ('income', 'expense', 'transfer')),
  icon text not null default 'pricetag-outline',
  color text not null default 'violet' check (color in ('blue', 'green', 'orange', 'red', 'violet', 'amber', 'teal')),
  unique nulls not distinct (user_id, name)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  bank_account_id uuid references public.bank_accounts (id) on delete set null,
  direction text not null check (direction in ('credit', 'debit')),
  amount bigint not null check (amount > 0),
  txn_at timestamptz not null,
  channel text not null default 'other' check (channel in ('upi', 'neft', 'imps', 'rtgs', 'atm', 'card', 'netbanking', 'cheque', 'cash', 'other')),
  counterparty text not null default '' check (char_length(counterparty) <= 120),
  description text not null default '' check (char_length(description) <= 300),
  reference text,
  category_id uuid references public.transaction_categories (id) on delete set null,
  is_self_transfer boolean not null default false,
  source text not null check (source in ('email', 'sms', 'shared', 'manual', 'import')),
  source_message_id uuid references public.messages (id) on delete set null,
  status text not null default 'confirmed' check (status in ('suggested', 'confirmed', 'rejected')),
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, dedupe_key)
);
create index transactions_user_time on public.transactions (user_id, txn_at desc) where deleted_at is null;
create index transactions_user_cat on public.transactions (user_id, category_id);
create trigger transactions_account_owner before insert or update of bank_account_id on public.transactions
  for each row execute function public.enforce_parent_owner('bank_accounts', 'bank_account_id');

-- bills ------------------------------------------------------------------------
create table public.bills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  provider text not null check (char_length(provider) <= 80),
  bill_type text not null check (bill_type in ('electricity', 'water', 'gas', 'internet', 'mobile_prepaid', 'mobile_postpaid', 'dth', 'rent', 'maintenance', 'credit_card', 'education', 'other')),
  consumer_ref_last4 text check (consumer_ref_last4 ~ '^\d{4}$'),
  expected_amount bigint not null check (expected_amount >= 0),
  due_date date not null,
  recurrence text not null default 'monthly' check (recurrence in ('monthly', 'bimonthly', 'quarterly', 'yearly', 'none')),
  autopay boolean not null default false,
  status text not null default 'confirmed' check (status in ('suggested', 'confirmed', 'rejected')),
  source_message_id uuid references public.messages (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index bills_user_due on public.bills (user_id, due_date) where deleted_at is null;

create table public.bill_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  bill_id uuid not null references public.bills (id) on delete cascade,
  transaction_id uuid unique references public.transactions (id) on delete set null,
  paid_amount bigint not null check (paid_amount > 0),
  paid_at timestamptz not null,
  reference text,
  match_method text not null check (match_method in ('user', 'deterministic', 'ai_suggested')),
  -- An AI suggestion is never a confirmed payment. When the user confirms it, the app
  -- switches match_method to 'user', so every confirmed payment has a non-AI origin.
  confirmed boolean not null default false,
  check (not (match_method = 'ai_suggested' and confirmed)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create trigger bill_payments_owner before insert or update on public.bill_payments
  for each row execute function public.enforce_parent_owner('bills', 'bill_id');
create trigger bill_payments_txn_owner before insert or update on public.bill_payments
  for each row execute function public.enforce_parent_owner('transactions', 'transaction_id');

-- insurance -----------------------------------------------------------------------
create table public.insurance_policies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  insurer text not null,
  policy_type text not null check (policy_type in ('health', 'life', 'term', 'vehicle', 'lic', 'general')),
  plan_name text not null,
  policy_no_last4 text check (policy_no_last4 ~ '^\d{4}$'),
  sum_insured bigint not null check (sum_insured >= 0),
  premium bigint not null check (premium >= 0),
  premium_frequency text not null check (premium_frequency in ('monthly', 'quarterly', 'half_yearly', 'yearly', 'single')),
  start_date date,
  expiry_date date,
  renewal_date date,
  maturity_date date,
  nominee_name text,
  status text not null default 'confirmed' check (status in ('suggested', 'confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index policies_user_renewal on public.insurance_policies (user_id, renewal_date);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  bucket text not null check (bucket in ('policy-documents', 'bills-and-receipts', 'bank-statements', 'personal-documents')),
  storage_path text not null,
  file_name text not null check (char_length(file_name) <= 120),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'text/csv')),
  size_bytes bigint not null check (size_bytes between 1 and 20971520),
  sha256 text not null,
  doc_type text not null default 'other',
  extraction_status text not null default 'none' check (extraction_status in ('none', 'pending', 'done', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, sha256),
  -- The path must start with the owner's id, matching the storage policy.
  check (split_part(storage_path, '/', 1) = user_id::text)
);

create table public.policy_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  policy_id uuid not null references public.insurance_policies (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  doc_role text not null default 'policy' check (doc_role in ('policy', 'receipt', 'endorsement')),
  created_at timestamptz not null default now(),
  unique (policy_id, document_id)
);
create trigger policy_documents_owner before insert on public.policy_documents
  for each row execute function public.enforce_parent_owner('insurance_policies', 'policy_id');

-- loans -----------------------------------------------------------------------------
create table public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  lender text not null,
  loan_type text not null check (loan_type in ('personal', 'home', 'vehicle', 'education', 'gold', 'other')),
  account_last4 text check (account_last4 ~ '^\d{4}$'),
  principal bigint not null check (principal > 0),
  interest_rate_bps int not null check (interest_rate_bps between 0 and 5000),
  emi_amount bigint not null check (emi_amount > 0),
  emi_day int not null check (emi_day between 1 and 31),
  tenure_months int not null check (tenure_months between 1 and 480),
  start_date date not null,
  outstanding bigint not null check (outstanding >= 0),
  status text not null default 'confirmed' check (status in ('suggested', 'confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.emi_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  installment_no int not null check (installment_no > 0),
  due_date date not null,
  amount bigint not null check (amount > 0),
  transaction_id uuid references public.transactions (id) on delete set null,
  paid boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (loan_id, installment_no)
);
create trigger emi_payments_owner before insert or update on public.emi_payments
  for each row execute function public.enforce_parent_owner('loans', 'loan_id');

-- subscriptions, expenses, budgets, goals --------------------------------------------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  service text not null,
  amount bigint not null check (amount > 0),
  cycle text not null check (cycle in ('weekly', 'monthly', 'quarterly', 'yearly')),
  next_renewal date not null,
  active boolean not null default true,
  status text not null default 'confirmed' check (status in ('suggested', 'confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index subscriptions_user_renewal on public.subscriptions (user_id, next_renewal);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  amount bigint not null check (amount > 0),
  spent_on date not null,
  category_id uuid references public.transaction_categories (id) on delete set null,
  payment_mode text not null default 'cash' check (payment_mode in ('cash', 'upi', 'card', 'other')),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  category_id uuid references public.transaction_categories (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  limit_amount bigint not null check (limit_amount > 0),
  alert_at_pct int not null default 80 check (alert_at_pct between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique nulls not distinct (user_id, category_id, month)
);

create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) <= 60),
  target_amount bigint not null check (target_amount > 0),
  saved_amount bigint not null default 0 check (saved_amount >= 0),
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- reminders & notifications -----------------------------------------------------------
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  entity_type text not null check (entity_type in ('bill', 'emi', 'policy', 'subscription', 'personal')),
  entity_id uuid,
  title text not null,
  subtitle text not null default '',
  amount bigint,
  remind_at timestamptz not null,
  due_date date not null,
  done boolean not null default false,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, dedupe_key)
);
create index reminders_due on public.reminders (remind_at) where not done and deleted_at is null;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reminder_id uuid references public.reminders (id) on delete set null,
  channel text not null default 'in_app' check (channel in ('push', 'local', 'in_app')),
  title text not null,
  body text not null default '',
  link text,
  sent_at timestamptz not null default now(),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index notifications_user_time on public.notifications (user_id, sent_at desc);

create table public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  fcm_token text not null unique,
  platform text not null default 'android',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- automation ---------------------------------------------------------------------------
create table public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  match jsonb not null,
  action jsonb not null,
  enabled boolean not null default true,
  priority int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index automation_rules_user on public.automation_rules (user_id, enabled, priority);

-- AI & audit (written by server only) ---------------------------------------------------
create table public.ai_task_config (
  task text primary key,
  model text not null default 'claude-opus-5-5',
  effort text not null default 'medium' check (effort in ('low', 'medium', 'high', 'xhigh', 'max')),
  max_tokens int not null default 2048,
  auto_accept_threshold numeric(3, 2) not null default 0.90,
  daily_free_limit int not null default 50,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.ai_processing_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  task text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cost_micros bigint not null default 0, -- US$ millionths
  latency_ms int not null default 0,
  outcome text not null check (outcome in ('ok', 'invalid_output', 'refused', 'error', 'quota')),
  entity_type text,
  entity_id uuid,
  created_at timestamptz not null default now()
  -- Prompt and response text are deliberately NOT stored.
);
create index ai_logs_user_day on public.ai_processing_logs (user_id, task, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null,
  actor_id uuid,
  action text not null,
  entity_type text,
  entity_id uuid,
  ip_hash text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_user_time on public.audit_logs (user_id, created_at desc);

create table public.rate_limits (
  user_id uuid not null references public.profiles (id) on delete cascade,
  bucket text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (user_id, bucket, window_start)
);

-- updated_at triggers for every table that has the column
do $$
declare t text;
begin
  for t in
    select c.table_name from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'updated_at' and c.table_name <> 'profiles'
      and c.table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
  end loop;
end $$;
