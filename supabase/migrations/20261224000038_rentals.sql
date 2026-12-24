-- Rental Manager: Property → Units → Agreements (one or more tenants) → Rent dues → Payments.
--
-- * Every agreement has its own billing: rent, due day (1–31, with an explicit month-end
--   fallback), cycle, grace days, optional late fee, proration, start / end dates.
-- * One rent due per agreement and billing period. period_key ('<agreement>:<period start>') is
--   unique, so generating dues again (retries, restarts, two phones) never creates duplicates.
-- * Payments are linked to dues through allocation rows: outstanding = due − allocations, a
--   payment can be split over several months, several payments can cover one month, and what is
--   not allocated stays as an advance. Reversing a payment keeps it (with the reason) and
--   reverses its allocations, so the outstanding comes back.
-- * UPI / bank references are recorded as given and stay "unverified" until the owner checks
--   them; nothing is verified automatically. No PINs, passwords or OTPs are stored.
-- * Nothing is hard-deleted by the app: tenants, agreements, dues and payments stay as history.
-- * New tables only: nothing existing is changed.

create table if not exists public.rental_properties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  property_name text not null check (char_length(btrim(property_name)) between 1 and 120),
  property_code text not null default '' check (char_length(property_code) <= 30),
  property_type text not null default 'independent_house'
    check (property_type in ('independent_house', 'apartment_building', 'multi_floor', 'flat', 'commercial', 'other')),
  address text not null default '' check (char_length(address) <= 300),
  city text not null default '' check (char_length(city) <= 80),
  state text not null default '' check (char_length(state) <= 80),
  pin_code text not null default '' check (pin_code = '' or pin_code ~ '^[0-9]{6}$'),
  description text not null default '' check (char_length(description) <= 2000),
  status text not null default 'active' check (status in ('active', 'archived')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.rental_units (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  property_id uuid not null references public.rental_properties (id) on delete cascade,
  unit_code text not null check (char_length(btrim(unit_code)) between 1 and 40),
  house_number text not null default '' check (char_length(house_number) <= 40),
  floor_number int check (floor_number between -5 and 200),
  bedrooms int check (bedrooms between 0 and 50),
  bathrooms int check (bathrooms between 0 and 50),
  area_sqft int check (area_sqft between 0 and 1000000),
  expected_rent bigint not null default 0 check (expected_rent >= 0),
  expected_deposit bigint not null default 0 check (expected_deposit >= 0),
  occupancy_status text not null default 'vacant' check (occupancy_status in ('vacant', 'occupied', 'reserved', 'maintenance')),
  available_from date,
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.rental_tenants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  mobile_number text not null default '' check (mobile_number = '' or mobile_number ~ '^\+?[0-9 ]{7,16}$'),
  alternate_mobile text not null default '' check (alternate_mobile = '' or alternate_mobile ~ '^\+?[0-9 ]{7,16}$'),
  email text not null default '' check (char_length(email) <= 160),
  permanent_address text not null default '' check (char_length(permanent_address) <= 300),
  occupation text not null default '' check (char_length(occupation) <= 80),
  -- Only the type and last 4 digits of an ID proof: the full number is not stored.
  id_proof_type text not null default '' check (char_length(id_proof_type) <= 40),
  id_proof_last4 text not null default '' check (id_proof_last4 = '' or id_proof_last4 ~ '^[A-Za-z0-9]{4}$'),
  emergency_contact_name text not null default '' check (char_length(emergency_contact_name) <= 120),
  emergency_contact_mobile text not null default '' check (emergency_contact_mobile = '' or emergency_contact_mobile ~ '^\+?[0-9 ]{7,16}$'),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.rental_agreements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  unit_id uuid not null references public.rental_units (id) on delete cascade,
  status text not null default 'active' check (status in ('draft', 'active', 'ended')),
  -- Rent per period (per month, or per week for weekly billing), in paise.
  monthly_rent bigint not null check (monthly_rent > 0),
  deposit_amount bigint not null default 0 check (deposit_amount >= 0),
  deposit_received bigint not null default 0 check (deposit_received >= 0),
  billing_frequency text not null default 'monthly' check (billing_frequency in ('monthly', 'weekly')),
  -- 'calendar_month': periods are calendar months, rent due on rent_due_day of each month.
  -- 'move_in_date': periods start on the move-in day each month, rent due on the first day.
  billing_cycle_type text not null default 'calendar_month' check (billing_cycle_type in ('calendar_month', 'move_in_date')),
  rent_due_day int not null default 1 check (rent_due_day between 1 and 31),
  -- When the due day does not exist in a month (31st in June, 30th in February).
  month_end_fallback text not null default 'last_day' check (month_end_fallback in ('last_day', 'next_month_first')),
  start_date date not null,
  end_date date,
  first_billing_date date,
  grace_days int not null default 0 check (grace_days between 0 and 60),
  late_fee_type text not null default 'none' check (late_fee_type in ('none', 'flat', 'per_day', 'percent')),
  late_fee_amount bigint not null default 0 check (late_fee_amount >= 0),
  late_fee_percent_bps int not null default 0 check (late_fee_percent_bps between 0 and 10000),
  -- A part period at move-in / move-out: charge the full period, or by days.
  proration text not null default 'full_period' check (proration in ('full_period', 'daily')),
  responsibility_type text not null default 'joint' check (responsibility_type in ('joint', 'equal', 'custom')),
  ended_on date,
  end_reason text not null default '' check (char_length(end_reason) <= 300),
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_date is null or end_date >= start_date),
  check (ended_on is null or ended_on >= start_date)
);
create index if not exists rental_agreements_unit on public.rental_agreements (unit_id) where deleted_at is null;

-- Rent changes from a date (the agreement's monthly_rent applies before the first revision).
create table if not exists public.rental_rent_revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  agreement_id uuid not null references public.rental_agreements (id) on delete cascade,
  effective_date date not null,
  monthly_rent bigint not null check (monthly_rent > 0),
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.rental_agreement_tenants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  agreement_id uuid not null references public.rental_agreements (id) on delete cascade,
  tenant_id uuid not null references public.rental_tenants (id) on delete cascade,
  occupancy_start date not null,
  occupancy_end date,
  is_primary boolean not null default false,
  contact_permission boolean not null default true,
  -- Custom split: an amount or a percentage (basis points) of the rent.
  rent_share_amount bigint check (rent_share_amount >= 0),
  rent_share_bps int check (rent_share_bps between 0 and 10000),
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (occupancy_end is null or occupancy_end >= occupancy_start)
);
create index if not exists rental_agreement_tenants_agreement on public.rental_agreement_tenants (agreement_id);
create index if not exists rental_agreement_tenants_tenant on public.rental_agreement_tenants (tenant_id);

create table if not exists public.rental_rent_dues (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  agreement_id uuid not null references public.rental_agreements (id) on delete cascade,
  -- '<agreement id>:<period start>': one due per agreement and period, ever.
  period_key text not null unique,
  period_start date not null,
  period_end date not null,
  due_date date not null,
  rent_amount bigint not null check (rent_amount >= 0),
  -- Added by the owner (never automatically).
  late_fee bigint not null default 0 check (late_fee >= 0),
  -- Corrections: + adds to what is due, − reduces it.
  adjustment bigint not null default 0,
  status text not null default 'open' check (status in ('open', 'waived', 'cancelled')),
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (period_end >= period_start)
);
create index if not exists rental_rent_dues_agreement on public.rental_rent_dues (agreement_id, period_start);

create table if not exists public.rental_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  agreement_id uuid not null references public.rental_agreements (id) on delete cascade,
  tenant_id uuid references public.rental_tenants (id) on delete set null,
  payment_date date not null,
  amount bigint not null check (amount > 0),
  payment_mode text not null default 'cash' check (payment_mode in ('cash', 'upi', 'bank_transfer', 'neft', 'imps', 'cheque', 'other')),
  entry_type text not null default 'manual' check (entry_type in ('manual', 'reference')),
  received_by text not null default '' check (char_length(received_by) <= 80),
  -- UPI / bank reference details, as given by the payer.
  txn_reference text not null default '' check (char_length(txn_reference) <= 60),
  bank_name text not null default '' check (char_length(bank_name) <= 80),
  upi_app text not null default '' check (char_length(upi_app) <= 40),
  txn_date date,
  payer_name text not null default '' check (char_length(payer_name) <= 120),
  verification text not null default 'verified' check (verification in ('unverified', 'verified', 'rejected')),
  verified_at timestamptz,
  status text not null default 'active' check (status in ('active', 'reversed')),
  reversed_at timestamptz,
  reversal_reason text not null default '' check (char_length(reversal_reason) <= 300),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (entry_type = 'manual' or char_length(btrim(txn_reference)) > 0)
);
create index if not exists rental_payments_agreement on public.rental_payments (agreement_id, payment_date);

create table if not exists public.rental_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  payment_id uuid not null references public.rental_payments (id) on delete cascade,
  due_id uuid not null references public.rental_rent_dues (id) on delete cascade,
  amount bigint not null check (amount > 0),
  -- Set when the payment is reversed or rejected: the amount is owed again.
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists rental_payment_allocations_payment on public.rental_payment_allocations (payment_id);
create index if not exists rental_payment_allocations_due on public.rental_payment_allocations (due_id);

-- What changed and when (payments recorded, reversed, verified; agreements ended; tenants moved).
create table if not exists public.rental_audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  agreement_id uuid references public.rental_agreements (id) on delete cascade,
  entity text not null check (char_length(entity) <= 40),
  entity_id uuid,
  action text not null check (char_length(action) <= 40),
  detail text not null default '' check (char_length(detail) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists rental_audit_log_agreement on public.rental_audit_log (agreement_id, created_at desc);

-- A row may only point at the same user's parent rows.
create or replace function public.rental_owned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ok boolean := true;
begin
  if tg_table_name = 'rental_units' then
    ok := exists (select 1 from public.rental_properties p where p.id = new.property_id and p.user_id = new.user_id);
  elsif tg_table_name = 'rental_agreements' then
    ok := exists (select 1 from public.rental_units u where u.id = new.unit_id and u.user_id = new.user_id);
  elsif tg_table_name in ('rental_rent_revisions', 'rental_rent_dues') then
    ok := exists (select 1 from public.rental_agreements a where a.id = new.agreement_id and a.user_id = new.user_id);
  elsif tg_table_name = 'rental_agreement_tenants' then
    ok := exists (select 1 from public.rental_agreements a where a.id = new.agreement_id and a.user_id = new.user_id)
      and exists (select 1 from public.rental_tenants t where t.id = new.tenant_id and t.user_id = new.user_id);
  elsif tg_table_name = 'rental_payments' then
    ok := exists (select 1 from public.rental_agreements a where a.id = new.agreement_id and a.user_id = new.user_id)
      and (new.tenant_id is null or exists (select 1 from public.rental_tenants t where t.id = new.tenant_id and t.user_id = new.user_id));
  elsif tg_table_name = 'rental_payment_allocations' then
    ok := exists (select 1 from public.rental_payments p where p.id = new.payment_id and p.user_id = new.user_id)
      and exists (select 1 from public.rental_rent_dues d where d.id = new.due_id and d.user_id = new.user_id);
  elsif tg_table_name = 'rental_audit_log' then
    ok := new.agreement_id is null or exists (select 1 from public.rental_agreements a where a.id = new.agreement_id and a.user_id = new.user_id);
  end if;
  if not ok then
    raise exception 'Linked record not found.' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- Allocations of one payment may not add up to more than the payment.
create or replace function public.rental_allocation_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  total bigint;
  paid bigint;
begin
  if new.reversed_at is not null then
    return new;
  end if;
  select amount into paid from public.rental_payments where id = new.payment_id;
  select coalesce(sum(amount), 0) into total from public.rental_payment_allocations
    where payment_id = new.payment_id and reversed_at is null and deleted_at is null and id <> new.id;
  if total + new.amount > paid then
    raise exception 'Allocations exceed the payment amount.' using errcode = '23514';
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['rental_properties', 'rental_units', 'rental_tenants', 'rental_agreements', 'rental_rent_revisions',
    'rental_agreement_tenants', 'rental_rent_dues', 'rental_payments', 'rental_payment_allocations', 'rental_audit_log'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    if t not in ('rental_properties', 'rental_tenants') then
      execute format('drop trigger if exists %I on public.%I', t || '_owned', t);
      execute format('create trigger %I before insert or update on public.%I for each row execute function public.rental_owned()', t || '_owned', t);
    end if;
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
end $$;

drop trigger if exists rental_payment_allocations_limit on public.rental_payment_allocations;
create trigger rental_payment_allocations_limit before insert or update on public.rental_payment_allocations
  for each row execute function public.rental_allocation_limit();

insert into public.app_features (key, name, description, route, sort_order) values
  ('rentals', 'Rentals', 'Properties, units, tenants, agreements, rent dues and payments', '/rentals', 16)
on conflict (key) do nothing;
