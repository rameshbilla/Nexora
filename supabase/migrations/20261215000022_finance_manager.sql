-- Nexora · 0022 · Finance manager: daily money, chit funds, lending & borrowing, bank interest.
--
-- * Daily income / expenses reuse the existing `transactions`, `bank_accounts` and
--   `transaction_categories` tables (no second ledger). A transfer between own accounts is two
--   rows (debit + credit, `is_self_transfer`) sharing `reference = 'transfer:<uuid>'`, written
--   in one insert statement. Missing default categories are added below.
-- * Money is integer paise; rates are basis points (2% = 200). Lending rates are per the
--   record's period (day / month / year); bank rates are per year.
-- * Lending: `lending_records.kind` is 'lent' or 'borrowed' (one table for both directions).
--   Payments keep principal and interest apart and store a snapshot of the balances when they
--   were recorded. A rate change is a dated row in `lending_rate_changes`: interest before that
--   date is never recalculated.
-- * Every change to these tables is written to `finance_audit` by a trigger (append-only for
--   the user: select only).
-- * Receipts reuse the private `bills-and-receipts` bucket: `documents` rows linked through
--   `finance_attachments`.
-- * Reminders are scheduled on the phone; nothing is stored in `reminders`. Per-category
--   switches live in `user_settings.finance_alerts`.

-- ---------------------------------------------------------------- default categories

insert into public.transaction_categories (user_id, name, kind, icon, color) values
  (null, 'Groceries', 'expense', 'basket-outline', 'green'),
  (null, 'Electricity', 'expense', 'flash-outline', 'amber'),
  (null, 'Home Loan EMI', 'expense', 'home-outline', 'amber'),
  (null, 'Chit Payment', 'expense', 'people-outline', 'violet'),
  (null, 'Other', 'expense', 'ellipsis-horizontal-outline', 'violet'),
  (null, 'Interest income', 'income', 'trending-up-outline', 'green')
on conflict do nothing;

-- ---------------------------------------------------------------- notification switches

alter table public.user_settings add column if not exists finance_alerts jsonb not null default '{}'::jsonb;
alter table public.user_settings drop constraint if exists user_settings_finance_alerts_object;
alter table public.user_settings add constraint user_settings_finance_alerts_object check (jsonb_typeof(finance_alerts) = 'object' and pg_column_size(finance_alerts) < 2000);

-- ---------------------------------------------------------------- chit funds

create table if not exists public.chit_funds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  organizer text not null default '' check (char_length(organizer) <= 80),
  chit_value bigint not null check (chit_value > 0 and chit_value <= 100000000000),
  months int not null check (months between 1 and 240),
  installment bigint not null check (installment > 0 and installment <= chit_value),
  start_date date not null,
  end_date date not null,
  due_day int not null check (due_day between 1 and 31),
  members int not null check (members between 1 and 1000),
  my_member_no int check (my_member_no between 1 and 1000),
  payout_month int check (payout_month between 1 and 240),
  payout_amount bigint check (payout_amount >= 0),
  payout_date date,
  auction_notes text not null default '' check (char_length(auction_notes) <= 500),
  notes text not null default '' check (char_length(notes) <= 2000),
  remind_days int[] not null default '{3,0}' check (cardinality(remind_days) <= 5 and array_position(remind_days, null) is null and 0 <= all (remind_days) and 30 >= all (remind_days)),
  reminders_on boolean not null default true,
  closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_date >= start_date),
  check (payout_month is null or payout_month <= months),
  check (my_member_no is null or my_member_no <= members)
);
create index if not exists chit_funds_user on public.chit_funds (user_id, start_date desc) where deleted_at is null;

-- One row per month that has something recorded (a payment or a dividend); the schedule
-- itself is computed from the chit.
create table if not exists public.chit_installments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  chit_id uuid not null references public.chit_funds (id) on delete cascade,
  month_no int not null check (month_no between 1 and 240),
  due_date date not null,
  -- What was due this month after the auction dividend (installment − dividend).
  amount_due bigint not null check (amount_due >= 0),
  dividend bigint not null default 0 check (dividend >= 0),
  paid_amount bigint not null default 0 check (paid_amount >= 0),
  paid_on date,
  payment_mode text check (payment_mode in ('cash', 'bank', 'upi', 'other')),
  reference text check (char_length(reference) <= 80),
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check ((paid_amount = 0) = (paid_on is null))
);
create unique index if not exists chit_installments_month on public.chit_installments (chit_id, month_no) where deleted_at is null;
create index if not exists chit_installments_user on public.chit_installments (user_id, due_date) where deleted_at is null;

-- ---------------------------------------------------------------- lending & borrowing

create table if not exists public.lending_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('lent', 'borrowed')),
  person_name text not null check (char_length(btrim(person_name)) between 1 and 80),
  mobile text check (mobile ~ '^\+?[0-9]{6,15}$'),
  principal bigint not null check (principal > 0 and principal <= 100000000000),
  -- Rate per `frequency` period at the start (2% a month = 200). Later changes: lending_rate_changes.
  rate_bps int not null check (rate_bps between 0 and 100000),
  method text not null default 'simple' check (method in ('simple', 'compound', 'flat', 'reducing')),
  frequency text not null default 'monthly' check (frequency in ('daily', 'monthly', 'yearly')),
  start_date date not null,
  due_date date,
  schedule text not null default 'one_time' check (schedule in ('one_time', 'monthly_interest', 'emi')),
  tenure_months int check (tenure_months between 1 and 600),
  notes text not null default '' check (char_length(notes) <= 2000),
  reminders_on boolean not null default true,
  closed_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (due_date is null or due_date >= start_date),
  check (schedule <> 'emi' or tenure_months is not null)
);
create index if not exists lending_records_user on public.lending_records (user_id, kind, start_date desc) where deleted_at is null;
create index if not exists lending_records_person on public.lending_records (user_id, lower(person_name)) where deleted_at is null;

create table if not exists public.lending_rate_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  record_id uuid not null references public.lending_records (id) on delete cascade,
  effective_date date not null,
  rate_bps int not null check (rate_bps between 0 and 100000),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists lending_rate_changes_day on public.lending_rate_changes (record_id, effective_date) where deleted_at is null;

create table if not exists public.lending_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  record_id uuid not null references public.lending_records (id) on delete cascade,
  -- 'payment' = money repaid (principal + interest); 'disbursement' = more principal given/taken.
  kind text not null default 'payment' check (kind in ('payment', 'disbursement')),
  paid_on date not null,
  amount bigint not null check (amount > 0 and amount <= 100000000000),
  principal_part bigint not null default 0 check (principal_part >= 0),
  interest_part bigint not null default 0 check (interest_part >= 0),
  method text not null default 'cash' check (method in ('cash', 'bank', 'upi', 'other')),
  -- Balances right after this entry, as shown when it was recorded (audit snapshot).
  principal_after bigint,
  interest_pending_after bigint,
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (principal_part + interest_part = amount),
  check (kind = 'payment' or interest_part = 0)
);
create index if not exists lending_payments_record on public.lending_payments (record_id, paid_on) where deleted_at is null;

-- ---------------------------------------------------------------- bank interest

create table if not exists public.interest_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  institution text not null check (char_length(btrim(institution)) between 1 and 80),
  nickname text not null default '' check (char_length(nickname) <= 60),
  account_type text not null default 'savings' check (account_type in ('savings', 'fd', 'rd', 'other')),
  -- 'slice' turns on the daily-credit tracker defaults; null for others.
  preset text check (preset in ('slice')),
  bank_account_id uuid references public.bank_accounts (id) on delete set null,
  opening_balance bigint not null check (opening_balance >= 0 and opening_balance <= 100000000000),
  opening_date date not null,
  -- Annual rate (7% = 700).
  rate_bps int not null default 0 check (rate_bps between 0 and 5000),
  day_basis int not null default 365 check (day_basis in (360, 365, 366)),
  -- 'daily_balance' = balance × rate ÷ day basis each day; 'fixed_daily' = a set amount a day.
  calc_method text not null default 'daily_balance' check (calc_method in ('daily_balance', 'fixed_daily')),
  fixed_daily bigint check (fixed_daily >= 0),
  credit_frequency text not null default 'quarterly' check (credit_frequency in ('daily', 'monthly', 'quarterly', 'half_yearly', 'yearly', 'maturity')),
  maturity_date date,
  monthly_deposit bigint check (monthly_deposit > 0),
  notes text not null default '' check (char_length(notes) <= 2000),
  reminders_on boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (calc_method <> 'fixed_daily' or fixed_daily is not null),
  check (maturity_date is null or maturity_date > opening_date),
  check (account_type <> 'rd' or monthly_deposit is not null)
);
create index if not exists interest_accounts_user on public.interest_accounts (user_id) where deleted_at is null;

create table if not exists public.bank_interest_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  account_id uuid not null references public.interest_accounts (id) on delete cascade,
  entry_date date not null,
  -- credit: interest the institution paid · accrual: interest it shows as earned, not yet paid ·
  -- deposit / withdrawal: money in / out · balance: the actual balance (a correction).
  kind text not null check (kind in ('credit', 'accrual', 'deposit', 'withdrawal', 'balance')),
  amount bigint not null check (amount >= 0 and amount <= 100000000000),
  opening_balance bigint,
  closing_balance bigint,
  notes text not null default '' check (char_length(notes) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists bank_interest_entries_account on public.bank_interest_entries (account_id, entry_date) where deleted_at is null;
-- One interest credit, accrual and balance correction per account per day.
create unique index if not exists bank_interest_entries_once on public.bank_interest_entries (account_id, entry_date, kind) where deleted_at is null and kind in ('credit', 'accrual', 'balance');

-- ---------------------------------------------------------------- receipts

create table if not exists public.finance_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  entity_type text not null check (entity_type in ('transaction', 'chit_fund', 'chit_installment', 'lending_record', 'lending_payment', 'interest_entry')),
  entity_id uuid not null,
  document_id uuid not null references public.documents (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (entity_type, entity_id, document_id)
);
create index if not exists finance_attachments_entity on public.finance_attachments (user_id, entity_type, entity_id);

-- ---------------------------------------------------------------- audit trail

create table if not exists public.finance_audit (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  table_name text not null,
  row_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_row jsonb,
  new_row jsonb,
  at timestamptz not null default now()
);
create index if not exists finance_audit_row on public.finance_audit (user_id, row_id, at desc);
alter table public.finance_audit enable row level security;
create policy finance_audit_select on public.finance_audit for select to authenticated using ((select auth.uid()) = user_id);
grant select on public.finance_audit to authenticated;

create or replace function public.finance_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  -- Only the user's own edits: skip no-op updates (e.g. updated_at only).
  if tg_op = 'UPDATE' and (o - 'updated_at') = (n - 'updated_at') then
    return new;
  end if;
  -- Account deletion cascades through these tables: nothing to audit once the profile is gone.
  if not exists (select 1 from public.profiles p where p.id = coalesce(n ->> 'user_id', o ->> 'user_id')::uuid) then
    return coalesce(new, old);
  end if;
  insert into public.finance_audit (user_id, table_name, row_id, action, old_row, new_row)
  values (coalesce(n ->> 'user_id', o ->> 'user_id')::uuid, tg_table_name, coalesce(n ->> 'id', o ->> 'id')::uuid, lower(tg_op), o, n);
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------- ownership of references

-- RLS checks only the row's own user_id; every id a row points at must belong to the same user.
create or replace function public.finance_refs_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb := to_jsonb(new);
  ok boolean := true;
begin
  case tg_table_name
    when 'chit_installments' then
      ok := exists (select 1 from public.chit_funds c where c.id = new.chit_id and c.user_id = new.user_id);
    when 'lending_rate_changes', 'lending_payments' then
      ok := exists (select 1 from public.lending_records l where l.id = (r ->> 'record_id')::uuid and l.user_id = new.user_id);
    when 'bank_interest_entries' then
      ok := exists (select 1 from public.interest_accounts a where a.id = new.account_id and a.user_id = new.user_id);
    when 'interest_accounts' then
      ok := new.bank_account_id is null or exists (select 1 from public.bank_accounts b where b.id = new.bank_account_id and b.user_id = new.user_id);
    when 'finance_attachments' then
      ok := exists (select 1 from public.documents d where d.id = new.document_id and d.user_id = new.user_id)
        and case new.entity_type
          when 'transaction' then exists (select 1 from public.transactions x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'chit_fund' then exists (select 1 from public.chit_funds x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'chit_installment' then exists (select 1 from public.chit_installments x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'lending_record' then exists (select 1 from public.lending_records x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'lending_payment' then exists (select 1 from public.lending_payments x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'interest_entry' then exists (select 1 from public.bank_interest_entries x where x.id = new.entity_id and x.user_id = new.user_id)
          else false
        end;
    else
      ok := true;
  end case;
  if not ok then
    raise exception 'Record not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- Deleting a record (hard delete) removes its receipt links.
create or replace function public.finance_attachments_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.finance_attachments f where f.entity_type = tg_argv[0] and f.entity_id = old.id and f.user_id = old.user_id;
  return old;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['chit_funds', 'chit_installments', 'lending_records', 'lending_rate_changes', 'lending_payments', 'interest_accounts', 'bank_interest_entries', 'finance_attachments'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    if t <> 'chit_funds' and t <> 'lending_records' then
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.finance_refs_owned()', t || '_owned', t);
    end if;
    if t <> 'finance_attachments' then
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.finance_audit_log()', t || '_audit', t);
    end if;
  end loop;
end $$;

create trigger transactions_attachments_cleanup after delete on public.transactions for each row execute function public.finance_attachments_cleanup('transaction');
create trigger chit_funds_attachments_cleanup after delete on public.chit_funds for each row execute function public.finance_attachments_cleanup('chit_fund');
create trigger chit_installments_attachments_cleanup after delete on public.chit_installments for each row execute function public.finance_attachments_cleanup('chit_installment');
create trigger lending_records_attachments_cleanup after delete on public.lending_records for each row execute function public.finance_attachments_cleanup('lending_record');
create trigger lending_payments_attachments_cleanup after delete on public.lending_payments for each row execute function public.finance_attachments_cleanup('lending_payment');
create trigger bank_interest_entries_attachments_cleanup after delete on public.bank_interest_entries for each row execute function public.finance_attachments_cleanup('interest_entry');
