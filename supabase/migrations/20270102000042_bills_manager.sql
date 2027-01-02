-- Bills Manager: categories, recurring templates, daily entries (milk, newspaper) and fuller payments.
--
-- * Bills and payments stay in the existing `bills` / `bill_payments` tables, so the calendar,
--   reminders, Home, SMS bill reading, AI chat and exports keep working from one set of records.
-- * New tables: bill_categories, recurring_bill_templates, bill_daily_entries.
-- * Attachments reuse `finance_attachments` (private bucket, signed URLs), payment changes are kept
--   in `finance_audit`, alerts go to `notifications`: no second copy of any of them.
-- * A bill made by a template carries `dedupe_key = tpl:<template>:<cycle date>`; the unique index
--   makes creating a cycle twice impossible, from any device.
-- * Nothing is ever marked paid here: a bill's status is always worked out from its payments.
-- * Additive: existing rows keep their values and every new column is nullable or has a default.

-- ---------------------------------------------------------------- categories

create table if not exists public.bill_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  -- Set for the built-in ones ('electricity'); null for the user's own.
  slug text check (slug ~ '^[a-z_]{2,30}$'),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  icon text not null default 'receipt-outline' check (icon ~ '^[a-z0-9-]{2,40}$'),
  color text not null default 'blue' check (color in ('blue', 'green', 'orange', 'red', 'violet', 'amber', 'teal')),
  description text not null default '' check (char_length(description) <= 200),
  active boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, slug)
);

-- ---------------------------------------------------------------- recurring templates

create table if not exists public.recurring_bill_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  category_id uuid references public.bill_categories (id) on delete set null,
  bill_type text not null default 'other' check (bill_type in ('electricity', 'water', 'gas', 'internet', 'mobile_prepaid', 'mobile_postpaid', 'dth', 'rent', 'maintenance', 'education', 'other')),
  provider text not null default '' check (char_length(provider) <= 80),
  consumer_ref_last4 text check (consumer_ref_last4 ~ '^\d{4}$'),
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'bimonthly', 'quarterly', 'half_yearly', 'yearly', 'custom')),
  -- 'custom': every N days / weeks / months.
  interval_count int not null default 1 check (interval_count between 1 and 366),
  interval_unit text not null default 'month' check (interval_unit in ('day', 'week', 'month')),
  -- First billing and due dates. Later cycles count from these, so a bill on the 31st stays on the
  -- last day of short months and returns to the 31st.
  start_date date not null,
  first_due_date date not null,
  end_date date,
  amount_type text not null default 'fixed' check (amount_type in ('fixed', 'variable')),
  amount bigint not null default 0 check (amount >= 0 and amount <= 100000000000),
  payment_method text check (payment_method in ('cash', 'upi', 'bank_transfer', 'debit_card', 'credit_card', 'net_banking', 'other')),
  autopay boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 1000),
  status text not null default 'active' check (status in ('active', 'paused', 'stopped')),
  remind_on boolean not null default true,
  remind_days int[] not null default '{3,1,0,-1}' check (cardinality(remind_days) <= 6 and array_position(remind_days, null) is null and -1 <= all (remind_days) and 30 >= all (remind_days)),
  -- Daily items (frequency = 'daily'): "1.5 litres a day at 60".
  unit text not null default '' check (char_length(unit) <= 20),
  default_qty numeric(10, 3) check (default_qty > 0),
  unit_price bigint check (unit_price > 0 and unit_price <= 1000000000),
  auto_entries boolean not null default false,
  due_after_days int not null default 5 check (due_after_days between 0 and 31),
  -- Cycles (or days) up to this date are done; the app never goes back over them.
  generated_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (first_due_date >= start_date),
  check (end_date is null or end_date >= start_date),
  check (frequency <> 'daily' or (default_qty is not null and unit_price is not null))
);
create index if not exists recurring_bill_templates_user on public.recurring_bill_templates (user_id) where deleted_at is null;

-- ---------------------------------------------------------------- bills: new columns

alter table public.bills
  add column if not exists name text not null default '' check (char_length(name) <= 80),
  add column if not exists category_id uuid references public.bill_categories (id) on delete set null,
  add column if not exists template_id uuid references public.recurring_bill_templates (id) on delete set null,
  add column if not exists dedupe_key text check (char_length(dedupe_key) <= 120),
  add column if not exists billing_date date,
  -- The amount was carried over from the last bill and waits for the real one.
  add column if not exists amount_estimated boolean not null default false,
  add column if not exists payment_method text check (payment_method in ('cash', 'upi', 'bank_transfer', 'debit_card', 'credit_card', 'net_banking', 'other')),
  add column if not exists notes text not null default '' check (char_length(notes) <= 1000),
  -- null = the user's general reminder setting. -1 = after the due date.
  add column if not exists remind_days int[] check (remind_days is null or (cardinality(remind_days) <= 6 and array_position(remind_days, null) is null and -1 <= all (remind_days) and 30 >= all (remind_days))),
  add column if not exists remind_on boolean not null default true,
  add column if not exists cancelled_at timestamptz;
create unique index if not exists bills_dedupe on public.bills (user_id, dedupe_key);
create index if not exists bills_template on public.bills (template_id, due_date) where template_id is not null;
create index if not exists bills_category on public.bills (category_id) where category_id is not null;

-- ---------------------------------------------------------------- daily entries

create table if not exists public.bill_daily_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  template_id uuid not null references public.recurring_bill_templates (id) on delete cascade,
  -- The month's bill this day is part of.
  bill_id uuid references public.bills (id) on delete set null,
  entry_date date not null,
  quantity numeric(10, 3) not null check (quantity > 0),
  unit_price bigint not null check (unit_price > 0 and unit_price <= 1000000000),
  amount bigint not null,
  vendor text not null default '' check (char_length(vendor) <= 80),
  notes text not null default '' check (char_length(notes) <= 300),
  -- Set on days the app filled in, so a skipped (deleted) day is not filled in again.
  dedupe_key text check (char_length(dedupe_key) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (user_id, dedupe_key),
  constraint bill_daily_entries_amount check (amount = round(quantity * unit_price))
);
create index if not exists bill_daily_entries_template on public.bill_daily_entries (template_id, entry_date) where deleted_at is null;

-- ---------------------------------------------------------------- payments: new columns

alter table public.bill_payments
  add column if not exists bank_account_id uuid references public.bank_accounts (id) on delete set null,
  add column if not exists method text check (method in ('cash', 'upi', 'bank_transfer', 'debit_card', 'credit_card', 'net_banking', 'other')),
  add column if not exists notes text not null default '' check (char_length(notes) <= 500),
  add column if not exists daily_entry_id uuid references public.bill_daily_entries (id) on delete set null;
create unique index if not exists bill_payments_daily_entry on public.bill_payments (daily_entry_id) where daily_entry_id is not null and deleted_at is null;

-- ---------------------------------------------------------------- ownership of references

-- Row security checks a row's own user_id; every id it points at must belong to the same user.
create or replace function public.bill_refs_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb := to_jsonb(new);
begin
  if (r ->> 'category_id') is not null and not exists (select 1 from public.bill_categories c where c.id = (r ->> 'category_id')::uuid and c.user_id = new.user_id)
    or (r ->> 'template_id') is not null and not exists (select 1 from public.recurring_bill_templates t where t.id = (r ->> 'template_id')::uuid and t.user_id = new.user_id)
    or (r ->> 'bill_id') is not null and not exists (select 1 from public.bills b where b.id = (r ->> 'bill_id')::uuid and b.user_id = new.user_id)
    or (r ->> 'bank_account_id') is not null and not exists (select 1 from public.bank_accounts a where a.id = (r ->> 'bank_account_id')::uuid and a.user_id = new.user_id)
    or (r ->> 'daily_entry_id') is not null and not exists (select 1 from public.bill_daily_entries e where e.id = (r ->> 'daily_entry_id')::uuid and e.user_id = new.user_id)
  then
    raise exception 'Record not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke execute on function public.bill_refs_owned() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['bill_categories', 'recurring_bill_templates', 'bill_daily_entries'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  foreach t in array array['recurring_bill_templates', 'bills', 'bill_daily_entries', 'bill_payments'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_refs_owned', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.bill_refs_owned()', t || '_refs_owned', t);
    -- Change history (append-only for the user).
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.finance_audit_log()', t || '_audit', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- attachments

alter table public.finance_attachments drop constraint if exists finance_attachments_entity_type_check;
alter table public.finance_attachments add constraint finance_attachments_entity_type_check check (entity_type in (
  'transaction', 'chit_fund', 'chit_installment', 'lending_record', 'lending_payment', 'interest_entry', 'calendar_event', 'bill', 'bill_payment'));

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
      ok := exists (select 1 from public.chit_funds c where c.id = new.chit_id and c.user_id = new.user_id)
        and ((r ->> 'bank_account_id') is null or exists (select 1 from public.bank_accounts b where b.id = (r ->> 'bank_account_id')::uuid and b.user_id = new.user_id))
        and ((r ->> 'transaction_id') is null or exists (select 1 from public.transactions x where x.id = (r ->> 'transaction_id')::uuid and x.user_id = new.user_id));
    when 'lending_rate_changes', 'lending_payments' then
      ok := exists (select 1 from public.lending_records l where l.id = (r ->> 'record_id')::uuid and l.user_id = new.user_id)
        and ((r ->> 'bank_account_id') is null or exists (select 1 from public.bank_accounts b where b.id = (r ->> 'bank_account_id')::uuid and b.user_id = new.user_id))
        and ((r ->> 'transaction_id') is null or exists (select 1 from public.transactions x where x.id = (r ->> 'transaction_id')::uuid and x.user_id = new.user_id));
    when 'bank_interest_entries' then
      ok := exists (select 1 from public.interest_accounts a where a.id = new.account_id and a.user_id = new.user_id);
    when 'interest_accounts' then
      ok := new.bank_account_id is null or exists (select 1 from public.bank_accounts b where b.id = new.bank_account_id and b.user_id = new.user_id);
    when 'calendar_events' then
      ok := (r ->> 'series_id') is null or exists (select 1 from public.calendar_events e where e.id = (r ->> 'series_id')::uuid and e.user_id = new.user_id);
    when 'calendar_event_exceptions' then
      ok := exists (select 1 from public.calendar_events e where e.id = (r ->> 'event_id')::uuid and e.user_id = new.user_id);
    when 'finance_attachments' then
      ok := exists (select 1 from public.documents d where d.id = new.document_id and d.user_id = new.user_id)
        and case new.entity_type
          when 'transaction' then exists (select 1 from public.transactions x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'chit_fund' then exists (select 1 from public.chit_funds x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'chit_installment' then exists (select 1 from public.chit_installments x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'lending_record' then exists (select 1 from public.lending_records x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'lending_payment' then exists (select 1 from public.lending_payments x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'interest_entry' then exists (select 1 from public.bank_interest_entries x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'calendar_event' then exists (select 1 from public.calendar_events x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'bill' then exists (select 1 from public.bills x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'bill_payment' then exists (select 1 from public.bill_payments x where x.id = new.entity_id and x.user_id = new.user_id)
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

drop trigger if exists bills_attachments_cleanup on public.bills;
create trigger bills_attachments_cleanup after delete on public.bills for each row execute function public.finance_attachments_cleanup('bill');
drop trigger if exists bill_payments_attachments_cleanup on public.bill_payments;
create trigger bill_payments_attachments_cleanup after delete on public.bill_payments for each row execute function public.finance_attachments_cleanup('bill_payment');

-- ---------------------------------------------------------------- status view (AI chat, reports)

-- Rebuilt so it includes the new columns and knows cancelled bills.
drop view if exists public.v_bill_status;
create view public.v_bill_status
with (security_invoker = true) as
select
  b.*,
  coalesce(p.paid, 0) as paid_amount,
  (b.due_date - current_date) as days_to_due,
  case
    when b.cancelled_at is not null then 'cancelled'
    when b.expected_amount > 0 and coalesce(p.paid, 0) >= b.expected_amount then 'paid'
    when coalesce(p.paid, 0) > 0 then 'partially_paid'
    when p.unconfirmed > 0 then 'unconfirmed'
    when b.due_date < current_date then 'overdue'
    when b.due_date <= current_date + 3 then 'due_soon'
    else 'upcoming'
  end as payment_status
from public.bills b
left join lateral (
  select
    sum(bp.paid_amount) filter (where bp.confirmed) as paid,
    count(*) filter (where not bp.confirmed) as unconfirmed
  from public.bill_payments bp
  where bp.bill_id = b.id and bp.deleted_at is null
) p on true
where b.deleted_at is null and b.status <> 'rejected';
grant select on public.v_bill_status to authenticated;

create or replace function public.fn_pending_bills(p_days int default 31)
returns table (id uuid, provider text, bill_type text, amount_due bigint, due_date date, days_to_due int, payment_status text)
language sql stable security invoker set search_path = '' as $$
  select id, coalesce(nullif(name, ''), provider), bill_type, expected_amount - paid_amount, due_date, days_to_due, payment_status
  from public.v_bill_status
  where payment_status not in ('paid', 'cancelled') and due_date <= current_date + p_days
  order by due_date;
$$;

-- The API sees the new tables and columns straight away.
notify pgrst, 'reload schema';
