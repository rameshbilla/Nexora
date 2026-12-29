-- Customer portal: tenants and borrowers sign in to Nexora with their own account.
--
-- * A customer is a normal Nexora account. Everything else in the app (money, chits, notes...)
--   is already private per account through RLS, so customers get their own empty copy of it.
-- * Rental and lending records stay where they are (rental_*, lending_*), owned by the house
--   owner / lender. customer_profiles only links a sign-in to one rental_tenants row and
--   customer_loans to lending_records: nothing is copied, and one person has one profile
--   whether they are a tenant, a borrower or both.
-- * Customers have NO table access to the owner's records. They read through portal_data() and
--   portal_receipt(), which find the customer from auth.uid(): no customer id is ever accepted
--   from the app.
-- * Only portal owners may manage customers: super admins, and accounts a super admin allows.
-- * user_id is the owner on every table here, as in the rest of the schema.
-- * New tables, plus: lending_payments.reference and notifications.push_accepted.

-- ================================================================ who may have customers

create table if not exists public.portal_owners (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  granted_by uuid,
  created_at timestamptz not null default now()
);

create or replace function public.is_portal_owner()
returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    exists (select 1 from public.portal_owners o where o.user_id = auth.uid())
    or exists (select 1 from auth.users u where u.id = auth.uid() and u.raw_app_meta_data ->> 'role' = 'super_admin')
  );
$$;

create or replace function public.portal_fail(p_code text, p_message text)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_message using errcode = p_code;
end;
$$;

create or replace function public.portal_assert_owner()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_portal_owner() then perform public.portal_fail('PT403', 'Only the owner can manage customers.'); end if;
end;
$$;

-- ================================================================ tables

-- What customers see about the owner, and how reminders are sent.
create table if not exists public.portal_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  phone text not null default '' check (phone = '' or phone ~ '^\+[1-9][0-9]{7,14}$'),
  address text not null default '' check (char_length(address) <= 300),
  -- Printed above the signature line of a receipt; empty = no signature area.
  signature_name text not null default '' check (char_length(signature_name) <= 80),
  -- Payment notes are the owner's own; shown to customers as "remarks" only when switched on.
  show_payment_notes boolean not null default false,
  reminders_on boolean not null default true,
  days_before int[] not null default '{3}' check (cardinality(days_before) <= 5 and 1 <= all (days_before) and 30 >= all (days_before)),
  on_due_day boolean not null default true,
  overdue_every int not null default 3 check (overdue_every between 0 and 30), -- 0 = no overdue reminders
  send_hour int not null default 9 check (send_hour between 6 and 21), -- India time
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.customer_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  customer_code text not null check (customer_code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 80),
  mobile text not null check (mobile ~ '^\+[1-9][0-9]{7,14}$'),
  email text not null default '' check (char_length(email) <= 160),
  username text not null check (username ~ '^[a-z0-9][a-z0-9._]{2,29}$'),
  roles text[] not null check (cardinality(roles) between 1 and 2 and roles <@ array['tenant', 'borrower']),
  tenant_id uuid references public.rental_tenants (id) on delete set null,
  -- The sign-in. created_account: made from this owner's invitation (so suspending blocks the
  -- whole account); false: the person already used Nexora (suspending only closes this portal).
  auth_user_id uuid references auth.users (id) on delete set null,
  created_account boolean not null default false,
  status text not null default 'invited' check (status in ('invited', 'active', 'suspended', 'deactivated')),
  status_reason text not null default '' check (char_length(status_reason) <= 300),
  status_at timestamptz not null default now(),
  activated_at timestamptz,
  last_seen_at timestamptz,
  notify_rent boolean not null default true,
  notify_loan boolean not null default true,
  notify_payments boolean not null default true,
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status not in ('active', 'suspended') or auth_user_id is not null),
  check (auth_user_id is distinct from user_id)
);
create unique index if not exists customer_profiles_code on public.customer_profiles (user_id, customer_code);
create unique index if not exists customer_profiles_username on public.customer_profiles (username) where status <> 'deactivated';
create unique index if not exists customer_profiles_mobile on public.customer_profiles (user_id, mobile) where status <> 'deactivated';
create unique index if not exists customer_profiles_tenant on public.customer_profiles (tenant_id) where tenant_id is not null and status <> 'deactivated';
create unique index if not exists customer_profiles_login on public.customer_profiles (user_id, auth_user_id) where auth_user_id is not null and status <> 'deactivated';
create index if not exists customer_profiles_auth on public.customer_profiles (auth_user_id) where auth_user_id is not null;

create table if not exists public.customer_loans (
  record_id uuid primary key references public.lending_records (id) on delete cascade,
  customer_id uuid not null references public.customer_profiles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists customer_loans_customer on public.customer_loans (customer_id);

-- Activation and password-reset links. Only a SHA-256 of the code is kept.
create table if not exists public.customer_invitations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  customer_id uuid not null references public.customer_profiles (id) on delete cascade,
  kind text not null default 'activate' check (kind in ('activate', 'reset')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  -- When the owner opened WhatsApp / SMS / the share sheet with it. Nexora cannot see delivery.
  shared_at timestamptz,
  shared_via text check (shared_via in ('whatsapp', 'sms', 'share', 'copy')),
  created_at timestamptz not null default now()
);
create index if not exists customer_invitations_customer on public.customer_invitations (customer_id, created_at desc);

create sequence if not exists public.payment_receipt_seq;

-- One valid receipt per payment. A receipt is a frozen copy of the facts it shows; when those
-- change it is kept, marked, and replaced by one with a new number.
create table if not exists public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('rent', 'loan')),
  payment_id uuid not null,
  receipt_no text not null unique,
  status text not null default 'valid' check (status in ('valid', 'void', 'replaced')),
  status_reason text not null default '' check (char_length(status_reason) <= 300),
  status_at timestamptz,
  replaced_by uuid references public.payment_receipts (id) on delete set null,
  snapshot jsonb not null,
  issued_at timestamptz not null default now(),
  issued_by uuid
);
create unique index if not exists payment_receipts_valid on public.payment_receipts (kind, payment_id) where status = 'valid';
create index if not exists payment_receipts_user on public.payment_receipts (user_id, issued_at desc);

-- Reminders and confirmations sent to customers. dedupe_key makes each one go out once.
create table if not exists public.customer_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  customer_id uuid not null references public.customer_profiles (id) on delete cascade,
  kind text not null check (kind in ('rent_upcoming', 'rent_due', 'rent_overdue', 'loan_upcoming', 'loan_due', 'loan_overdue', 'payment_received', 'payment_reversed', 'account')),
  dedupe_key text not null unique check (char_length(dedupe_key) <= 160),
  title text not null check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 300),
  notification_id uuid references public.notifications (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists customer_notices_customer on public.customer_notices (customer_id, created_at desc);

create table if not exists public.customer_audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  customer_id uuid references public.customer_profiles (id) on delete cascade,
  actor_id uuid,
  action text not null check (char_length(action) <= 40),
  detail text not null default '' check (char_length(detail) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists customer_audit_log_customer on public.customer_audit_log (customer_id, created_at desc);

-- One row: when the reminder job last ran (it has no sign-in, so it limits itself).
create table if not exists public.portal_job_runs (
  job text primary key,
  ran_at timestamptz not null default now()
);

alter table public.lending_payments add column if not exists reference text not null default '' check (char_length(reference) <= 60);
-- Phones Google accepted the push for (null = not sent, or not known).
alter table public.notifications add column if not exists push_accepted int;

-- Owners read their own rows; every write goes through the functions below. Customers read none.
do $$
declare t text;
begin
  foreach t in array array['portal_owners', 'portal_settings', 'customer_profiles', 'customer_loans', 'customer_invitations',
    'payment_receipts', 'customer_notices', 'customer_audit_log', 'portal_job_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if t not in ('portal_job_runs', 'customer_invitations') then
      execute format('drop policy if exists %I on public.%I', t || '_select', t);
      execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
      execute format('grant select on public.%I to authenticated', t);
      execute format('grant select on public.%I to service_role', t);
    end if;
  end loop;
end $$;
revoke all on sequence public.payment_receipt_seq from anon, authenticated;

drop trigger if exists portal_settings_updated_at on public.portal_settings;
create trigger portal_settings_updated_at before update on public.portal_settings for each row execute function public.set_updated_at();
drop trigger if exists customer_profiles_updated_at on public.customer_profiles;
create trigger customer_profiles_updated_at before update on public.customer_profiles for each row execute function public.set_updated_at();

-- The customer deleted their own account: the owner's records stay, the profile is closed.
create or replace function public.customer_login_removed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.auth_user_id is not null and new.auth_user_id is null then
    new.status := 'deactivated';
    new.status_reason := 'The customer deleted their account';
    new.status_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists customer_login_removed on public.customer_profiles;
create trigger customer_login_removed before update on public.customer_profiles for each row execute function public.customer_login_removed();

-- ================================================================ suspension

-- True for a sign-in made from an owner's invitation that is suspended or deactivated.
create or replace function public.portal_blocked()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.customer_profiles c
    where c.auth_user_id = auth.uid() and c.created_account and c.status in ('suspended', 'deactivated')
  );
$$;

create or replace function public.portal_owner_contact(p_owner uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', coalesce(nullif(s.display_name, ''), nullif(p.full_name, ''), 'Your owner'),
    'phone', coalesce(s.phone, ''), 'address', coalesce(s.address, ''), 'signature', coalesce(s.signature_name, ''))
  from public.profiles p left join public.portal_settings s on s.user_id = p.id
  where p.id = p_owner;
$$;

create or replace function public.portal_blocked_info()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', c.status, 'reason', c.status_reason, 'owner', public.portal_owner_contact(c.user_id) - 'address' - 'signature')
  from public.customer_profiles c
  where c.auth_user_id = auth.uid() and c.created_account and c.status in ('suspended', 'deactivated')
  limit 1;
$$;

-- Runs before every REST / RPC request (PostgREST db-pre-request), so an access token issued
-- before the suspension stops working at once instead of when it expires.
create or replace function public.portal_request_check()
returns void
language plpgsql stable set search_path = '' as $$
begin
  if public.portal_blocked() then
    raise exception 'Your account is suspended.' using errcode = 'PT403', hint = 'account_suspended', detail = public.portal_blocked_info()::text;
  end if;
end;
$$;

-- Files and live updates do not pass through PostgREST: the same check as a restrictive policy.
do $$
declare r record;
begin
  drop policy if exists portal_not_blocked on storage.objects;
  create policy portal_not_blocked on storage.objects as restrictive for all to authenticated
    using (not (select public.portal_blocked())) with check (not (select public.portal_blocked()));
  for r in select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' loop
    execute format('drop policy if exists portal_not_blocked on public.%I', r.tablename);
    execute format('create policy portal_not_blocked on public.%I as restrictive for select to authenticated using (not (select public.portal_blocked()))', r.tablename);
  end loop;
end $$;

-- ================================================================ reading: what a customer sees

-- The rent payment belongs to this customer: theirs by name, or unnamed on an agreement where
-- they are the primary tenant.
create or replace function public.portal_owns_rent_payment(p_customer uuid, p_payment uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.customer_profiles c
    join public.rental_payments y on y.id = p_payment and y.user_id = c.user_id and y.deleted_at is null
    join public.rental_agreement_tenants l on l.agreement_id = y.agreement_id and l.tenant_id = c.tenant_id and l.deleted_at is null
    where c.id = p_customer and 'tenant' = any (c.roles) and (y.tenant_id = c.tenant_id or (y.tenant_id is null and l.is_primary)));
$$;

-- Everything one customer may see, for portal_data() (the customer), customer_view() (their
-- owner) and the reminder job. Not callable by app users.
--  * Dues: only periods inside the customer's own stay.
--  * Payments: their own (or unnamed ones, for the primary tenant). What a co-tenant paid is
--    only visible as part of the month's paid total.
create or replace function public.portal_customer_json(p_customer uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'code', c.customer_code, 'name', c.full_name, 'mobile', c.mobile, 'email', c.email, 'username', c.username,
    'roles', to_jsonb(c.roles), 'status', c.status,
    'prefs', jsonb_build_object('rent', c.notify_rent, 'loan', c.notify_loan, 'payments', c.notify_payments),
    'owner', public.portal_owner_contact(c.user_id),
    'agreements', case when 'tenant' = any (c.roles) and c.tenant_id is not null then coalesce((
      select jsonb_agg(jsonb_build_object(
        'agreement', jsonb_build_object('id', a.id, 'status', a.status, 'monthly_rent', a.monthly_rent, 'deposit_amount', a.deposit_amount,
          'deposit_received', a.deposit_received, 'billing_frequency', a.billing_frequency, 'billing_cycle_type', a.billing_cycle_type,
          'rent_due_day', a.rent_due_day, 'month_end_fallback', a.month_end_fallback, 'start_date', a.start_date, 'end_date', a.end_date,
          'first_billing_date', a.first_billing_date, 'grace_days', a.grace_days, 'late_fee_type', a.late_fee_type, 'late_fee_amount', a.late_fee_amount,
          'late_fee_percent_bps', a.late_fee_percent_bps, 'proration', a.proration, 'responsibility_type', a.responsibility_type, 'ended_on', a.ended_on),
        'property', jsonb_build_object('name', p.property_name, 'type', p.property_type,
          'address', concat_ws(', ', nullif(p.address, ''), nullif(p.city, ''), nullif(p.state, ''), nullif(p.pin_code, ''))),
        'unit', jsonb_build_object('code', u.unit_code, 'house_number', u.house_number, 'floor', u.floor_number, 'bedrooms', u.bedrooms, 'bathrooms', u.bathrooms, 'area_sqft', u.area_sqft),
        'stay', jsonb_build_object('from', l.occupancy_start, 'to', l.occupancy_end, 'primary', l.is_primary, 'share_amount', l.rent_share_amount, 'share_bps', l.rent_share_bps,
          'tenants', (select count(*) from public.rental_agreement_tenants o where o.agreement_id = a.id and o.deleted_at is null
            and o.occupancy_start <= ref.day and coalesce(o.occupancy_end, 'infinity'::date) >= ref.day)),
        'revisions', coalesce((select jsonb_agg(jsonb_build_object('effective_date', r.effective_date, 'monthly_rent', r.monthly_rent, 'deleted_at', null) order by r.effective_date)
          from public.rental_rent_revisions r where r.agreement_id = a.id and r.deleted_at is null), '[]'),
        'dues', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'period_start', d.period_start, 'period_end', d.period_end, 'due_date', d.due_date,
            'rent_amount', d.rent_amount, 'late_fee', d.late_fee, 'adjustment', d.adjustment, 'status', d.status,
            'paid', coalesce((select sum(x.amount) from public.rental_payment_allocations x join public.rental_payments q on q.id = x.payment_id
              where x.due_id = d.id and x.reversed_at is null and x.deleted_at is null and q.deleted_at is null and q.status = 'active' and q.verification = 'verified'), 0)) order by d.period_start)
          from public.rental_rent_dues d where d.agreement_id = a.id and d.deleted_at is null and d.status <> 'cancelled'
            and d.period_end >= l.occupancy_start and (l.occupancy_end is null or d.period_start <= l.occupancy_end)), '[]'),
        'payments', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'payment_date', y.payment_date, 'amount', y.amount, 'payment_mode', y.payment_mode,
            'txn_reference', y.txn_reference, 'bank_name', y.bank_name, 'upi_app', y.upi_app, 'verification', y.verification, 'status', y.status,
            'reversal_reason', y.reversal_reason, 'created_at', y.created_at, 'remarks', case when s.show_payment_notes then y.notes else '' end,
            'allocations', coalesce((select jsonb_agg(jsonb_build_object('due_id', x.due_id, 'amount', x.amount)) from public.rental_payment_allocations x
              where x.payment_id = y.id and x.reversed_at is null and x.deleted_at is null), '[]')) order by y.payment_date desc, y.created_at desc)
          from public.rental_payments y where y.agreement_id = a.id and y.deleted_at is null
            and (y.tenant_id = c.tenant_id or (y.tenant_id is null and l.is_primary))), '[]')
      ) order by a.status, a.start_date desc)
      from public.rental_agreement_tenants l
      join public.rental_agreements a on a.id = l.agreement_id and a.user_id = c.user_id and a.deleted_at is null and a.status <> 'draft'
      join public.rental_units u on u.id = a.unit_id
      join public.rental_properties p on p.id = u.property_id
      -- Today, or the last day of a stay that is over: who shared the rent then.
      cross join lateral (select greatest(l.occupancy_start, least(current_date, coalesce(l.occupancy_end, current_date))) as day) ref
      where l.tenant_id = c.tenant_id and l.user_id = c.user_id and l.deleted_at is null), '[]') else '[]' end,
    'loans', case when 'borrower' = any (c.roles) then coalesce((
      select jsonb_agg(jsonb_build_object(
        'record', jsonb_build_object('id', r.id, 'kind', r.kind, 'principal', r.principal, 'rate_bps', r.rate_bps, 'method', r.method, 'frequency', r.frequency,
          'start_date', r.start_date, 'due_date', r.due_date, 'schedule', r.schedule, 'tenure_months', r.tenure_months, 'closed_on', r.closed_on),
        'rates', coalesce((select jsonb_agg(jsonb_build_object('effective_date', g.effective_date, 'rate_bps', g.rate_bps) order by g.effective_date)
          from public.lending_rate_changes g where g.record_id = r.id and g.deleted_at is null), '[]'),
        'payments', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'kind', y.kind, 'paid_on', y.paid_on, 'amount', y.amount, 'principal_part', y.principal_part,
            'interest_part', y.interest_part, 'method', y.method, 'reference', y.reference, 'created_at', y.created_at,
            'remarks', case when s.show_payment_notes then y.notes else '' end) order by y.paid_on desc, y.created_at desc)
          from public.lending_payments y where y.record_id = r.id and y.deleted_at is null), '[]')
      ) order by (r.closed_on is not null), r.start_date desc)
      from public.customer_loans k join public.lending_records r on r.id = k.record_id and r.user_id = c.user_id and r.kind = 'lent' and r.deleted_at is null
      where k.customer_id = c.id), '[]') else '[]' end,
    -- Receipts of the customer's own payments, old ones included (marked void / replaced).
    'receipts', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'payment_id', e.payment_id, 'receipt_no', e.receipt_no, 'status', e.status,
        'status_reason', e.status_reason, 'issued_at', e.issued_at, 'amount', e.snapshot #> '{payment,amount}', 'date', e.snapshot #> '{payment,date}') order by e.issued_at desc)
      from public.payment_receipts e where e.user_id = c.user_id and (
        (e.kind = 'rent' and 'tenant' = any (c.roles) and exists (select 1 from public.rental_payments y where y.id = e.payment_id and public.portal_owns_rent_payment(c.id, y.id)))
        or (e.kind = 'loan' and 'borrower' = any (c.roles) and exists (select 1 from public.lending_payments y join public.customer_loans k on k.record_id = y.record_id where y.id = e.payment_id and k.customer_id = c.id)))), '[]')
  )
  from public.customer_profiles c left join public.portal_settings s on s.user_id = c.user_id
  where c.id = p_customer;
$$;

-- The signed-in customer's own rent and loans. [] for everyone who is not a customer.
create or replace function public.portal_data()
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if auth.uid() is null then perform public.portal_fail('PT403', 'Sign in to continue.'); end if;
  update public.customer_profiles set last_seen_at = now()
    where auth_user_id = auth.uid() and status = 'active' and (last_seen_at is null or last_seen_at < now() - interval '5 minutes');
  select coalesce(jsonb_agg(public.portal_customer_json(c.id) order by c.created_at), '[]') into v
    from public.customer_profiles c where c.auth_user_id = auth.uid() and c.status = 'active';
  return v;
end;
$$;

create or replace function public.portal_set_prefs(p_rent boolean, p_loan boolean, p_payments boolean)
returns void
language sql security definer set search_path = '' as $$
  update public.customer_profiles set notify_rent = p_rent, notify_loan = p_loan, notify_payments = p_payments
  where auth_user_id = auth.uid() and status = 'active';
$$;

-- The owner's preview of exactly what a customer sees.
create or replace function public.customer_view(p_customer uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.portal_assert_owner();
  if not exists (select 1 from public.customer_profiles where id = p_customer and user_id = auth.uid()) then
    perform public.portal_fail('PT404', 'That customer was not found.');
  end if;
  return public.portal_customer_json(p_customer);
end;
$$;

-- ================================================================ receipts

create or replace function public.portal_rent_snapshot(p_payment uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with pay as (select * from public.rental_payments where id = p_payment),
  mine as (select x.due_id, sum(x.amount) as amount from public.rental_payment_allocations x
    where x.payment_id = p_payment and x.reversed_at is null and x.deleted_at is null group by x.due_id),
  -- Rent that had fallen due by the payment date, plus any later month this payment covers.
  due as (
    select d.*, greatest(0, d.rent_amount + d.late_fee + d.adjustment) as total, coalesce(m.amount, 0) as now_paid,
      coalesce((select sum(x.amount) from public.rental_payment_allocations x join public.rental_payments q on q.id = x.payment_id, pay
        where x.due_id = d.id and x.reversed_at is null and x.deleted_at is null and q.deleted_at is null and q.status = 'active' and q.verification = 'verified'
          and (q.payment_date, q.created_at, q.id) < (pay.payment_date, pay.created_at, pay.id)), 0) as before
    from public.rental_rent_dues d join pay on pay.agreement_id = d.agreement_id left join mine m on m.due_id = d.id
    where d.deleted_at is null and d.status = 'open' and (d.due_date <= pay.payment_date or m.due_id is not null)
  )
  select jsonb_build_object(
    'owner', public.portal_owner_contact(pay.user_id),
    'party', (select jsonb_build_object('name', t.full_name, 'code', coalesce(c.customer_code, ''), 'mobile', coalesce(nullif(t.mobile_number, ''), c.mobile, ''))
      from public.rental_agreement_tenants l join public.rental_tenants t on t.id = l.tenant_id
      left join public.customer_profiles c on c.tenant_id = t.id and c.status <> 'deactivated'
      where l.agreement_id = pay.agreement_id and l.deleted_at is null and (t.id = pay.tenant_id or (pay.tenant_id is null and l.is_primary)) limit 1),
    'property', (select jsonb_build_object('name', p.property_name, 'unit', concat_ws(' / ', u.unit_code, nullif(u.house_number, '')),
        'address', concat_ws(', ', nullif(p.address, ''), nullif(p.city, ''), nullif(p.state, ''), nullif(p.pin_code, '')))
      from public.rental_agreements a join public.rental_units u on u.id = a.unit_id join public.rental_properties p on p.id = u.property_id where a.id = pay.agreement_id),
    'payment', jsonb_build_object('amount', pay.amount, 'date', pay.payment_date, 'mode', pay.payment_mode, 'reference', pay.txn_reference,
      'remarks', case when (select show_payment_notes from public.portal_settings s where s.user_id = pay.user_id) then pay.notes else '' end),
    'periods', coalesce((select jsonb_agg(jsonb_build_object('from', period_start, 'to', period_end, 'rent', total, 'paid', now_paid, 'left', greatest(0, total - before - now_paid)) order by period_start) from due where now_paid > 0), '[]'),
    'rent', coalesce((select sum(total) from due where now_paid > 0), 0),
    'previous_pending', coalesce((select sum(greatest(0, total - before)) from due), 0),
    'remaining', coalesce((select sum(greatest(0, total - before - now_paid)) from due), 0),
    'advance', pay.amount - coalesce((select sum(amount) from mine), 0)
  ) from pay;
$$;

create or replace function public.portal_loan_snapshot(p_payment uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with pay as (select * from public.lending_payments where id = p_payment),
  sums as (
    select coalesce(sum(y.amount) filter (where y.kind = 'disbursement'), 0) as given,
      coalesce(sum(y.principal_part) filter (where y.kind = 'payment'), 0) as repaid
    from public.lending_payments y, pay
    where y.record_id = pay.record_id and y.deleted_at is null and (y.paid_on, y.created_at, y.id) <= (pay.paid_on, pay.created_at, pay.id)
  )
  select jsonb_build_object(
    'owner', public.portal_owner_contact(pay.user_id),
    'party', jsonb_build_object('name', coalesce(c.full_name, r.person_name), 'code', coalesce(c.customer_code, ''), 'mobile', coalesce(c.mobile, r.mobile, '')),
    'loan', jsonb_build_object('id', upper(left(r.id::text, 8)), 'principal', r.principal, 'rate_bps', r.rate_bps, 'method', r.method, 'frequency', r.frequency, 'start_date', r.start_date),
    'payment', jsonb_build_object('amount', pay.amount, 'date', pay.paid_on, 'mode', pay.method, 'reference', pay.reference, 'principal', pay.principal_part, 'interest', pay.interest_part,
      'remarks', case when (select show_payment_notes from public.portal_settings s where s.user_id = pay.user_id) then pay.notes else '' end),
    -- Compound loans add interest to the principal, so the balance recorded with the payment is used.
    'principal_after', case when r.method = 'compound' then to_jsonb(pay.principal_after) else to_jsonb(greatest(0, r.principal + sums.given - sums.repaid)) end,
    'interest_after', to_jsonb(pay.interest_pending_after)
  )
  from pay join public.lending_records r on r.id = pay.record_id cross join sums
  left join public.customer_loans k on k.record_id = r.id left join public.customer_profiles c on c.id = k.customer_id;
$$;

-- The receipt of one payment, for its owner or its customer. Issued on first request; the same
-- receipt (same number) afterwards, until a fact it shows changes. Only payments that count.
create or replace function public.portal_receipt(p_kind text, p_payment uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_ok boolean;
  v_snap jsonb;
  v_old public.payment_receipts;
  v_new public.payment_receipts;
begin
  if auth.uid() is null then perform public.portal_fail('PT403', 'Sign in to continue.'); end if;
  if p_kind = 'rent' then
    select user_id, status = 'active' and verification = 'verified' into v_owner, v_ok from public.rental_payments where id = p_payment and deleted_at is null;
  elsif p_kind = 'loan' then
    select y.user_id, y.kind = 'payment' and r.kind = 'lent' into v_owner, v_ok
      from public.lending_payments y join public.lending_records r on r.id = y.record_id where y.id = p_payment and y.deleted_at is null and r.deleted_at is null;
  end if;
  -- The same answer for "does not exist" and "not yours".
  if v_owner is null or not (v_owner = auth.uid() or exists (
      select 1 from public.customer_profiles c where c.auth_user_id = auth.uid() and c.status = 'active' and c.user_id = v_owner and (
        (p_kind = 'rent' and public.portal_owns_rent_payment(c.id, p_payment))
        or (p_kind = 'loan' and 'borrower' = any (c.roles) and exists (select 1 from public.lending_payments y join public.customer_loans k on k.record_id = y.record_id where y.id = p_payment and k.customer_id = c.id))))) then
    perform public.portal_fail('PT404', 'That payment was not found.');
  end if;
  if not v_ok then perform public.portal_fail('PT409', 'A receipt is available once the payment is verified.'); end if;

  perform pg_advisory_xact_lock(hashtextextended('receipt:' || p_payment::text, 0));
  v_snap := case when p_kind = 'rent' then public.portal_rent_snapshot(p_payment) else public.portal_loan_snapshot(p_payment) end;
  select * into v_old from public.payment_receipts where kind = p_kind and payment_id = p_payment and status = 'valid';
  -- A changed name or address alone does not replace a receipt already given out.
  if v_old.id is not null and (v_old.snapshot - 'owner' - 'party') = (v_snap - 'owner' - 'party') then
    return to_jsonb(v_old) - 'user_id' - 'issued_by';
  end if;
  if v_old.id is not null then
    update public.payment_receipts set status = 'replaced', status_reason = 'The balances on this receipt changed', status_at = now() where id = v_old.id;
  end if;
  insert into public.payment_receipts (user_id, kind, payment_id, receipt_no, snapshot, issued_by)
  values (v_owner, p_kind, p_payment,
    'NXR-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-' || lpad(nextval('public.payment_receipt_seq')::text, 6, '0'), v_snap, auth.uid())
  returning * into v_new;
  if v_old.id is not null then update public.payment_receipts set replaced_by = v_new.id where id = v_old.id; end if;
  return to_jsonb(v_new) - 'user_id' - 'issued_by';
end;
$$;

-- A reversed, rejected, deleted or corrected payment voids its receipt at once.
create or replace function public.portal_void_receipt()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_reason text;
begin
  if tg_table_name = 'rental_payments' then
    v_kind := 'rent';
    if new.status = 'reversed' and old.status <> 'reversed' then v_reason := 'Payment reversed';
    elsif new.verification <> 'verified' and old.verification = 'verified' then v_reason := 'Payment no longer verified';
    elsif new.deleted_at is not null and old.deleted_at is null then v_reason := 'Payment removed';
    elsif (new.amount, new.payment_date, new.payment_mode, new.txn_reference) is distinct from (old.amount, old.payment_date, old.payment_mode, old.txn_reference) then v_reason := 'Payment corrected';
    end if;
  else
    v_kind := 'loan';
    if new.deleted_at is not null and old.deleted_at is null then v_reason := 'Payment removed';
    elsif (new.amount, new.principal_part, new.interest_part, new.paid_on, new.method, new.reference)
      is distinct from (old.amount, old.principal_part, old.interest_part, old.paid_on, old.method, old.reference) then v_reason := 'Payment corrected';
    end if;
  end if;
  if v_reason is not null then
    update public.payment_receipts set status = 'void', status_reason = v_reason, status_at = now() where kind = v_kind and payment_id = new.id and status = 'valid';
  end if;
  return new;
end;
$$;
drop trigger if exists rental_payments_void_receipt on public.rental_payments;
create trigger rental_payments_void_receipt after update on public.rental_payments for each row execute function public.portal_void_receipt();
drop trigger if exists lending_payments_void_receipt on public.lending_payments;
create trigger lending_payments_void_receipt after update on public.lending_payments for each row execute function public.portal_void_receipt();

-- ================================================================ notices

-- Adds a notice and its in-app notification (which the notifications_push trigger sends to the
-- phone). False when that notice already went out or the customer switched the kind off.
create or replace function public.portal_notice(p_customer uuid, p_kind text, p_key text, p_title text, p_body text, p_link text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare c public.customer_profiles; v_id uuid; v_note uuid;
begin
  select * into c from public.customer_profiles where id = p_customer and status = 'active';
  if c.id is null then return false; end if;
  if (p_kind like 'rent\_%' and not c.notify_rent) or (p_kind like 'loan\_%' and not c.notify_loan) or (p_kind like 'payment\_%' and not c.notify_payments) then return false; end if;
  insert into public.customer_notices (user_id, customer_id, kind, dedupe_key, title, body)
  values (c.user_id, c.id, p_kind, p_key, p_title, p_body) on conflict (dedupe_key) do nothing returning id into v_id;
  if v_id is null then return false; end if;
  insert into public.notifications (user_id, channel, title, body, link) values (c.auth_user_id, 'in_app', p_title, p_body, p_link) returning id into v_note;
  update public.customer_notices set notification_id = v_note where id = v_id;
  return true;
end;
$$;

-- "Payment received" / "payment changed", without amounts (they show on lock screens).
create or replace function public.portal_payment_notice()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    if tg_table_name = 'rental_payments' then
      if new.status = 'active' and new.verification = 'verified' and new.deleted_at is null and new.payment_date >= current_date - 7
         and (tg_op = 'INSERT' or old.verification <> 'verified') then
        for r in select c.id from public.customer_profiles c where c.user_id = new.user_id and c.status = 'active' and public.portal_owns_rent_payment(c.id, new.id) loop
          perform public.portal_notice(r.id, 'payment_received', 'paid:' || new.id || ':' || r.id, 'Rent payment received', 'Your rent payment is recorded. Open Nexora for the receipt.', '/portal/receipts');
        end loop;
      elsif tg_op = 'UPDATE' and old.status = 'active' and old.verification = 'verified' and (new.status = 'reversed' or new.verification = 'rejected') then
        for r in select c.id from public.customer_profiles c where c.user_id = new.user_id and c.status = 'active' and public.portal_owns_rent_payment(c.id, new.id) loop
          perform public.portal_notice(r.id, 'payment_reversed', 'undone:' || new.id || ':' || r.id, 'A rent payment was reversed', 'Its receipt is no longer valid. Open Nexora to see your balance.', '/portal/rent');
        end loop;
      end if;
    elsif new.kind = 'payment' then
      if tg_op = 'INSERT' and new.deleted_at is null and new.paid_on >= current_date - 7 then
        for r in select k.customer_id as id from public.customer_loans k where k.record_id = new.record_id loop
          perform public.portal_notice(r.id, 'payment_received', 'paid:' || new.id || ':' || r.id, 'Loan payment received', 'Your loan payment is recorded. Open Nexora for the receipt.', '/portal/receipts');
        end loop;
      elsif tg_op = 'UPDATE' and new.deleted_at is not null and old.deleted_at is null then
        for r in select k.customer_id as id from public.customer_loans k where k.record_id = new.record_id loop
          perform public.portal_notice(r.id, 'payment_reversed', 'undone:' || new.id || ':' || r.id, 'A loan payment was removed', 'Its receipt is no longer valid. Open Nexora to see your balance.', '/portal/loans');
        end loop;
      end if;
    end if;
  exception when others then
    raise warning 'customer notice skipped: %', sqlerrm; -- never blocks saving a payment
  end;
  return new;
end;
$$;
drop trigger if exists rental_payments_notice on public.rental_payments;
create trigger rental_payments_notice after insert or update on public.rental_payments for each row execute function public.portal_payment_notice();
drop trigger if exists lending_payments_notice on public.lending_payments;
create trigger lending_payments_notice after insert or update on public.lending_payments for each row execute function public.portal_payment_notice();

create or replace function public.push_result(p_id uuid, p_accepted int)
returns void language sql security definer set search_path = '' as $$
  update public.notifications set push_accepted = p_accepted where id = p_id;
$$;

-- ================================================================ owner: managing customers

create or replace function public.customer_log(p_customer uuid, p_action text, p_detail text default '', p_actor uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.customer_audit_log (user_id, customer_id, actor_id, action, detail)
  select user_id, id, coalesce(p_actor, auth.uid()), p_action, left(p_detail, 300) from public.customer_profiles where id = p_customer;
$$;

create or replace function public.customers_overview()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.portal_assert_owner();
  return coalesce((
    select jsonb_agg(to_jsonb(c) - 'user_id' - 'auth_user_id' || jsonb_build_object(
      'has_login', c.auth_user_id is not null,
      'last_sign_in_at', case when c.created_account then u.last_sign_in_at end,
      'loan_ids', coalesce((select jsonb_agg(k.record_id) from public.customer_loans k where k.customer_id = c.id), '[]'),
      'invite', (select jsonb_build_object('id', i.id, 'kind', i.kind, 'created_at', i.created_at, 'expires_at', i.expires_at, 'used_at', i.used_at, 'revoked_at', i.revoked_at, 'shared_at', i.shared_at, 'shared_via', i.shared_via)
        from public.customer_invitations i where i.customer_id = c.id order by i.created_at desc limit 1)
    ) order by lower(c.full_name))
    from public.customer_profiles c left join auth.users u on u.id = c.auth_user_id
    where c.user_id = auth.uid()), '[]');
end;
$$;

-- Creates or edits a customer. Links are checked against the owner's own records.
create or replace function public.customer_save(p jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := (p ->> 'id')::uuid;
  v_old public.customer_profiles;
  v_name text := btrim(coalesce(p ->> 'full_name', ''));
  v_mobile text := btrim(coalesce(p ->> 'mobile', ''));
  v_user text := lower(btrim(coalesce(p ->> 'username', '')));
  v_code text := upper(btrim(coalesce(p ->> 'customer_code', '')));
  v_roles text[] := array(select distinct jsonb_array_elements_text(coalesce(p -> 'roles', '[]')) order by 1);
  v_tenant uuid := nullif(p ->> 'tenant_id', '')::uuid;
  v_loans uuid[] := array(select jsonb_array_elements_text(coalesce(p -> 'loan_ids', '[]'))::uuid);
  v_taken text;
begin
  perform public.portal_assert_owner();
  if v_name = '' then perform public.portal_fail('PT422', 'Enter the customer''s name.'); end if;
  if v_mobile !~ '^\+[1-9][0-9]{7,14}$' then perform public.portal_fail('PT422', 'Enter a valid mobile number.'); end if;
  if v_user !~ '^[a-z0-9][a-z0-9._]{2,29}$' then perform public.portal_fail('PT422', 'The username needs 3 to 30 letters, numbers, dots or underscores.'); end if;
  if cardinality(v_roles) = 0 or not v_roles <@ array['tenant', 'borrower'] then perform public.portal_fail('PT422', 'Choose tenant, borrower or both.'); end if;
  if not 'tenant' = any (v_roles) then v_tenant := null; end if;
  if not 'borrower' = any (v_roles) then v_loans := '{}'; end if;

  if v_id is not null then
    select * into v_old from public.customer_profiles where id = v_id and user_id = auth.uid() for update;
    if v_old.id is null then perform public.portal_fail('PT404', 'That customer was not found.'); end if;
    if v_old.status = 'deactivated' then perform public.portal_fail('PT409', 'This account is closed and can no longer be changed.'); end if;
    -- The username is the sign-in: fixed once the account exists.
    if v_old.auth_user_id is not null then v_user := v_old.username; end if;
  end if;
  if v_tenant is not null and not exists (select 1 from public.rental_tenants where id = v_tenant and user_id = auth.uid() and deleted_at is null) then
    perform public.portal_fail('PT422', 'That tenant record was not found.');
  end if;
  if exists (select 1 from unnest(v_loans) x where not exists (select 1 from public.lending_records r where r.id = x and r.user_id = auth.uid() and r.kind = 'lent' and r.deleted_at is null)) then
    perform public.portal_fail('PT422', 'That loan was not found among the money you lent.');
  end if;
  select full_name into v_taken from public.customer_profiles where user_id = auth.uid() and status <> 'deactivated' and id is distinct from v_id
    and (mobile = v_mobile or (v_tenant is not null and tenant_id = v_tenant)) limit 1;
  if v_taken is not null then perform public.portal_fail('PT409', v_taken || ' already uses this mobile number or tenant record. Edit that customer and add the role there.'); end if;
  select c.full_name into v_taken from public.customer_loans k join public.customer_profiles c on c.id = k.customer_id where k.record_id = any (v_loans) and k.customer_id is distinct from v_id limit 1;
  if v_taken is not null then perform public.portal_fail('PT409', 'One of these loans is already linked to ' || v_taken || '.'); end if;
  if v_old.auth_user_id is null and (
      exists (select 1 from public.customer_profiles where username = v_user and status <> 'deactivated' and id is distinct from v_id)
      or exists (select 1 from auth.users where email = v_user || '@users.nexora.app')) then
    perform public.portal_fail('PT409', 'The username "' || v_user || '" is already taken.');
  end if;
  if v_code = '' then
    perform pg_advisory_xact_lock(hashtextextended('customer_code:' || auth.uid()::text, 0));
    v_code := coalesce(v_old.customer_code, 'NX-' || lpad((coalesce((select max(substring(customer_code from '^NX-([0-9]{1,9})$')::int) from public.customer_profiles where user_id = auth.uid()), 0) + 1)::text, 4, '0'));
  end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{1,19}$' then perform public.portal_fail('PT422', 'The customer ID can have letters, numbers and dashes (2 to 20).'); end if;
  if exists (select 1 from public.customer_profiles where user_id = auth.uid() and customer_code = v_code and id is distinct from v_id) then
    perform public.portal_fail('PT409', 'The customer ID ' || v_code || ' is already used.');
  end if;

  if v_id is null then
    insert into public.customer_profiles (user_id, customer_code, full_name, mobile, email, username, roles, tenant_id, notes)
    values (auth.uid(), v_code, v_name, v_mobile, lower(btrim(coalesce(p ->> 'email', ''))), v_user, v_roles, v_tenant, btrim(coalesce(p ->> 'notes', '')))
    returning id into v_id;
    perform public.customer_log(v_id, 'created', array_to_string(v_roles, ' + '));
  else
    update public.customer_profiles set customer_code = v_code, full_name = v_name, mobile = v_mobile, email = lower(btrim(coalesce(p ->> 'email', ''))),
      username = v_user, roles = v_roles, tenant_id = v_tenant, notes = btrim(coalesce(p ->> 'notes', '')) where id = v_id;
    perform public.customer_log(v_id, 'edited', concat_ws(', ',
      case when v_old.roles <> v_roles then 'roles: ' || array_to_string(v_roles, ' + ') end,
      case when v_old.mobile <> v_mobile then 'mobile changed' end,
      case when v_old.tenant_id is distinct from v_tenant then 'tenant record changed' end));
  end if;
  delete from public.customer_loans where customer_id = v_id and not record_id = any (v_loans);
  insert into public.customer_loans (record_id, customer_id, user_id) select x, v_id, auth.uid() from unnest(v_loans) x on conflict do nothing;
  return v_id;
end;
$$;

-- A 16-character code (80 random bits), shown once. Older open codes of the customer stop working.
create or replace function public.customer_invite(p_customer uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.customer_profiles;
  abc constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; -- no 0 O 1 I
  b bytea := extensions.gen_random_bytes(16);
  v_code text := '';
  v_kind text;
  i public.customer_invitations;
begin
  perform public.portal_assert_owner();
  select * into c from public.customer_profiles where id = p_customer and user_id = auth.uid() for update;
  if c.id is null then perform public.portal_fail('PT404', 'That customer was not found.'); end if;
  if c.status in ('suspended', 'deactivated') then perform public.portal_fail('PT409', 'Activate the account first.'); end if;
  if c.auth_user_id is not null and not c.created_account then
    perform public.portal_fail('PT409', 'This customer uses their own Nexora account and resets the password themselves.');
  end if;
  v_kind := case when c.auth_user_id is null then 'activate' else 'reset' end;
  if (select count(*) from public.customer_invitations where customer_id = c.id and created_at > now() - interval '1 hour') >= 10 then
    perform public.portal_fail('PT409', 'Too many links were made for this customer. Try again in an hour.');
  end if;
  for n in 0..15 loop v_code := v_code || substr(abc, (get_byte(b, n) & 31) + 1, 1); end loop;
  update public.customer_invitations set revoked_at = now() where customer_id = c.id and used_at is null and revoked_at is null;
  insert into public.customer_invitations (user_id, customer_id, kind, token_hash, expires_at)
  values (c.user_id, c.id, v_kind, encode(extensions.digest(v_code, 'sha256'), 'hex'), now() + case when v_kind = 'activate' then interval '7 days' else interval '24 hours' end)
  returning * into i;
  perform public.customer_log(c.id, case when v_kind = 'activate' then 'invitation created' else 'reset link created' end, 'valid until ' || to_char(i.expires_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI'));
  if v_kind = 'reset' then
    perform public.portal_notice(c.id, 'account', 'reset:' || i.id, 'Password reset link created', 'Your owner made a link to reset your Nexora password. If you did not ask for it, contact them.', '/portal');
  end if;
  return jsonb_build_object('id', i.id, 'code', v_code, 'kind', v_kind, 'expires_at', i.expires_at);
end;
$$;

create or replace function public.customer_invite_shared(p_invite uuid, p_via text)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_customer uuid;
begin
  perform public.portal_assert_owner();
  update public.customer_invitations set shared_at = now(), shared_via = p_via where id = p_invite and user_id = auth.uid() returning customer_id into v_customer;
  if v_customer is not null then perform public.customer_log(v_customer, 'link shared', 'opened with ' || p_via || '; delivery is not confirmed'); end if;
end;
$$;

-- Sign-ins (only for accounts made from the invitation), changes and notices of one customer.
create or replace function public.customer_activity(p_customer uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.customer_profiles;
begin
  perform public.portal_assert_owner();
  select * into c from public.customer_profiles where id = p_customer and user_id = auth.uid();
  if c.id is null then perform public.portal_fail('PT404', 'That customer was not found.'); end if;
  return jsonb_build_object(
    'logins', case when c.created_account and c.auth_user_id is not null then coalesce((select jsonb_agg(jsonb_build_object('at', x.at, 'event', x.event) order by x.at desc)
      from (select e.at, e.event from public.auth_events e where e.user_id = c.auth_user_id and e.event in ('signed_in', 'signed_out', 'sign_in_failed') order by e.at desc limit 30) x), '[]') else '[]' end,
    'changes', coalesce((select jsonb_agg(jsonb_build_object('at', x.created_at, 'action', x.action, 'detail', x.detail, 'by_customer', x.actor_id is not distinct from c.auth_user_id and c.auth_user_id is not null) order by x.created_at desc)
      from (select * from public.customer_audit_log l where l.customer_id = c.id order by l.created_at desc limit 50) x), '[]'),
    'notices', coalesce((select jsonb_agg(jsonb_build_object('at', x.created_at, 'kind', x.kind, 'title', x.title, 'saved', x.notification_id is not null, 'read_at', n.read_at,
        'push_sent_at', n.push_sent_at, 'push_accepted', n.push_accepted) order by x.created_at desc)
      from (select * from public.customer_notices q where q.customer_id = c.id order by q.created_at desc limit 50) x left join public.notifications n on n.id = x.notification_id), '[]'));
end;
$$;

create or replace function public.portal_settings_save(p jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.portal_assert_owner();
  insert into public.portal_settings (user_id, display_name, phone, address, signature_name, show_payment_notes, reminders_on, days_before, on_due_day, overdue_every, send_hour)
  values (auth.uid(), btrim(coalesce(p ->> 'display_name', '')), btrim(coalesce(p ->> 'phone', '')), btrim(coalesce(p ->> 'address', '')), btrim(coalesce(p ->> 'signature_name', '')),
    coalesce((p ->> 'show_payment_notes')::boolean, false), coalesce((p ->> 'reminders_on')::boolean, true),
    array(select distinct x::int from jsonb_array_elements_text(coalesce(p -> 'days_before', '[3]')) x order by 1),
    coalesce((p ->> 'on_due_day')::boolean, true), coalesce((p ->> 'overdue_every')::int, 3), coalesce((p ->> 'send_hour')::int, 9))
  on conflict (user_id) do update set display_name = excluded.display_name, phone = excluded.phone, address = excluded.address, signature_name = excluded.signature_name,
    show_payment_notes = excluded.show_payment_notes, reminders_on = excluded.reminders_on, days_before = excluded.days_before, on_due_day = excluded.on_due_day,
    overdue_every = excluded.overdue_every, send_hour = excluded.send_hour;
end;
$$;

-- A super admin lets another account have its own customers (or stops it).
create or replace function public.portal_owner_set(p_user uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users u where u.id = auth.uid() and u.raw_app_meta_data ->> 'role' = 'super_admin') then
    perform public.portal_fail('PT403', 'Only the super admin can do this.');
  end if;
  if p_on then
    if exists (select 1 from public.customer_profiles where auth_user_id = p_user and created_account and status <> 'deactivated') then
      perform public.portal_fail('PT409', 'A customer account cannot manage customers.');
    end if;
    insert into public.portal_owners (user_id, granted_by) values (p_user, auth.uid()) on conflict do nothing;
  else
    delete from public.portal_owners where user_id = p_user;
  end if;
end;
$$;

-- Who has been allowed, for the super admin's user list. Empty for everyone else.
create or replace function public.portal_owner_ids()
returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(o.user_id), '{}') from public.portal_owners o
  where exists (select 1 from auth.users u where u.id = auth.uid() and u.raw_app_meta_data ->> 'role' = 'super_admin');
$$;

-- ================================================================ activation (Edge Function, service role)

create or replace function public.customer_code_hash(p_code text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex');
$$;

create or replace function public.customer_invite_open(p_code text)
returns public.customer_invitations
language sql stable security definer set search_path = '' as $$
  select i.* from public.customer_invitations i join public.customer_profiles c on c.id = i.customer_id
  where i.token_hash = public.customer_code_hash(p_code) and i.used_at is null and i.revoked_at is null and i.expires_at > now()
    and c.status in ('invited', 'active') and (i.kind = 'reset') = (c.auth_user_id is not null);
$$;

-- What the activation screen shows. Null for a wrong, used, replaced or expired code.
create or replace function public.customer_invite_inspect(p_code text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind', i.kind, 'name', c.full_name, 'username', c.username, 'owner', public.portal_owner_contact(c.user_id) ->> 'name', 'expires_at', i.expires_at)
  from public.customer_invite_open(p_code) i join public.customer_profiles c on c.id = i.customer_id;
$$;

-- Takes the code (once, even for two requests at the same time) before the password is set.
create or replace function public.customer_invite_claim(p_code text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.customer_invitations; c public.customer_profiles;
begin
  select * into i from public.customer_invite_open(p_code);
  if i.id is null then return null; end if;
  update public.customer_invitations set used_at = now() where id = i.id and used_at is null returning * into i;
  if i.id is null then return null; end if;
  select * into c from public.customer_profiles where id = i.customer_id;
  return jsonb_build_object('invite_id', i.id, 'kind', i.kind, 'customer_id', c.id, 'name', c.full_name, 'username', c.username, 'auth_user_id', c.auth_user_id);
end;
$$;

create or replace function public.customer_invite_release(p_invite uuid)
returns void language sql security definer set search_path = '' as $$
  update public.customer_invitations set used_at = null where id = p_invite;
$$;

create or replace function public.customer_invite_finish(p_invite uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare i public.customer_invitations;
begin
  select * into i from public.customer_invitations where id = p_invite;
  if i.kind = 'activate' then
    update public.customer_profiles set auth_user_id = p_user, created_account = true, status = 'active', status_reason = '', status_at = now(), activated_at = now()
      where id = i.customer_id and auth_user_id is null and status = 'invited';
    if not found then perform public.portal_fail('PT409', 'This invitation is no longer open.'); end if;
    perform public.customer_log(i.customer_id, 'account activated', '', p_user);
    insert into public.notifications (user_id, channel, title, body, link)
      select user_id, 'in_app', 'Customer account activated', full_name || ' can now sign in.', '/customers/' || id from public.customer_profiles where id = i.customer_id;
  else
    perform public.customer_log(i.customer_id, 'password reset', '', p_user);
  end if;
end;
$$;

-- Someone who already uses Nexora joins with their own account instead of getting a second one.
create or replace function public.customer_accept_invite(p_code text)
returns void
language plpgsql security definer set search_path = '' as $$
declare i public.customer_invitations;
begin
  if auth.uid() is null then perform public.portal_fail('PT403', 'Sign in to continue.'); end if;
  if not public.consume_portal_try('accept:' || auth.uid()::text, 10) then perform public.portal_fail('PT409', 'Too many attempts. Please wait an hour and try again.'); end if;
  select * into i from public.customer_invite_open(p_code);
  if i.id is null or i.kind <> 'activate' then perform public.portal_fail('PT404', 'This code is wrong, already used or expired. Ask your owner for a new one.'); end if;
  if i.user_id = auth.uid() then perform public.portal_fail('PT409', 'This is your own invitation. Send it to your customer.'); end if;
  if exists (select 1 from public.customer_profiles where user_id = i.user_id and auth_user_id = auth.uid() and status <> 'deactivated') then
    perform public.portal_fail('PT409', 'Your account is already linked to this owner.');
  end if;
  update public.customer_invitations set used_at = now() where id = i.id and used_at is null;
  if not found then perform public.portal_fail('PT409', 'This invitation was just used.'); end if;
  update public.customer_profiles set auth_user_id = auth.uid(), created_account = false, status = 'active', status_reason = '', status_at = now(), activated_at = now() where id = i.customer_id;
  perform public.customer_log(i.customer_id, 'account linked', 'existing Nexora account');
  insert into public.notifications (user_id, channel, title, body, link)
    select user_id, 'in_app', 'Customer account activated', full_name || ' joined with an existing Nexora account.', '/customers/' || id from public.customer_profiles where id = i.customer_id;
end;
$$;

-- Hourly limit for guesses, on the same counters as the admin sign-in.
create or replace function public.consume_portal_try(p_bucket text, p_limit int)
returns boolean language sql security definer set search_path = '' as $$
  select public.admin_login_attempt('portal:' || p_bucket, p_limit, interval '1 hour');
$$;

-- Sign-in with a mobile number: the accounts it could mean (one person may rent from two owners).
create or replace function public.customer_login_emails(p_mobile text)
returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(e), '{}') from (
    select distinct u.email::text as e from public.customer_profiles c join auth.users u on u.id = c.auth_user_id
    where c.mobile = p_mobile and c.created_account and c.status <> 'deactivated' order by 1 limit 3) x;
$$;

-- Why a sign-in was refused, told only to someone who knows the password.
create or replace function public.customer_blocked_reason(p_email text, p_password text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', c.status, 'reason', c.status_reason, 'owner', public.portal_owner_contact(c.user_id) - 'address' - 'signature')
  from auth.users u join public.customer_profiles c on c.auth_user_id = u.id and c.created_account and c.status in ('suspended', 'deactivated')
  where u.email = lower(p_email) and coalesce(u.encrypted_password, '') <> '' and u.encrypted_password = extensions.crypt(p_password, u.encrypted_password)
  limit 1;
$$;

-- "Forgot password": tells the owner. True when it was a customer (the caller never says which).
create or replace function public.customer_forgot(p_identifier text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.notifications (user_id, channel, title, body, link)
  select c.user_id, 'in_app', 'Password reset request', c.full_name || ' (' || c.customer_code || ') asked for a new password. Open to send a reset link.', '/customers/' || c.id
  from public.customer_profiles c where (c.username = lower(p_identifier) or c.mobile = p_identifier) and c.created_account and c.status = 'active' limit 3;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Changes the status (Edge Function; p_owner is the verified caller) and says which sign-in to block.
create or replace function public.customer_status_apply(p_owner uuid, p_customer uuid, p_status text, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.customer_profiles;
begin
  select * into c from public.customer_profiles where id = p_customer and user_id = p_owner for update;
  if c.id is null then perform public.portal_fail('PT404', 'That customer was not found.'); end if;
  if c.status = 'deactivated' then perform public.portal_fail('PT409', 'This account is closed for good. Add the customer again to give them a new one.'); end if;
  if p_status not in ('active', 'suspended', 'deactivated') then perform public.portal_fail('PT422', 'Choose a valid status.'); end if;
  if c.auth_user_id is null and p_status <> 'deactivated' then perform public.portal_fail('PT409', 'The customer has not activated the account yet.'); end if;
  update public.customer_profiles set status = p_status, status_reason = case when p_status = 'active' then '' else left(btrim(p_reason), 300) end, status_at = now() where id = c.id;
  if p_status = 'deactivated' then update public.customer_invitations set revoked_at = now() where customer_id = c.id and used_at is null and revoked_at is null; end if;
  perform public.customer_log(c.id, case p_status when 'active' then 'reactivated' else p_status end, btrim(p_reason), p_owner);
  return jsonb_build_object('auth_user_id', case when c.created_account then c.auth_user_id end, 'previous', c.status, 'previous_reason', c.status_reason);
end;
$$;

-- Ends every session: refresh tokens stop working and Edge Functions refuse the old access token.
create or replace function public.customer_end_sessions(p_user uuid)
returns void language sql security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_user;
$$;

-- ================================================================ reminder job (Edge Function, service role)

-- The job URL needs no sign-in, so a run is allowed at most every 10 minutes.
create or replace function public.portal_job_claim()
returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.portal_job_runs as j (job, ran_at) values ('reminders', now())
  on conflict (job) do update set ran_at = now() where j.ran_at < now() - interval '10 minutes';
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

create or replace function public.portal_reminder_batch(p_after uuid default null, p_limit int default 100)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('customer', public.portal_customer_json(x.id), 'settings', x.settings) order by x.id), '[]') from (
    select c.id, jsonb_build_object('days_before', coalesce(s.days_before, '{3}'), 'on_due_day', coalesce(s.on_due_day, true), 'overdue_every', coalesce(s.overdue_every, 3)) as settings
    from public.customer_profiles c left join public.portal_settings s on s.user_id = c.user_id
    where c.status = 'active' and coalesce(s.reminders_on, true) and (p_after is null or c.id > p_after)
      and extract(hour from now() at time zone 'Asia/Kolkata') >= coalesce(s.send_hour, 9) and extract(hour from now() at time zone 'Asia/Kolkata') <= 21
    order by c.id limit p_limit) x;
$$;

-- Rent dues worked out by the job with the app's own rules (period_key keeps them single), then
-- advances already received are put towards them, oldest first, as the app does.
create or replace function public.portal_dues_add(p_agreement uuid, p_rows jsonb)
returns int
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; n int; p record; d record; v_free bigint; v_take bigint;
begin
  select user_id into v_owner from public.rental_agreements where id = p_agreement and deleted_at is null and status in ('active', 'ended') for update;
  if v_owner is null then return 0; end if;
  insert into public.rental_rent_dues (user_id, agreement_id, period_key, period_start, period_end, due_date, rent_amount, notes)
  select v_owner, p_agreement, p_agreement || ':' || (r ->> 'start'), (r ->> 'start')::date, (r ->> 'end')::date, (r ->> 'due')::date, (r ->> 'rent')::bigint, case when (r ->> 'partial')::boolean then 'Part period' else '' end
  from jsonb_array_elements(p_rows) r on conflict (period_key) do nothing;
  get diagnostics n = row_count;
  if n = 0 then return 0; end if;
  for p in select y.id, y.user_id, y.amount - coalesce((select sum(x.amount) from public.rental_payment_allocations x where x.payment_id = y.id and x.reversed_at is null and x.deleted_at is null), 0) as free
      from public.rental_payments y where y.agreement_id = p_agreement and y.deleted_at is null and y.status = 'active' and y.verification = 'verified' order by y.payment_date, y.created_at loop
    v_free := p.free;
    for d in select q.id, greatest(0, q.rent_amount + q.late_fee + q.adjustment) - coalesce((select sum(x.amount) from public.rental_payment_allocations x where x.due_id = q.id and x.reversed_at is null and x.deleted_at is null), 0) as owed
        from public.rental_rent_dues q where q.agreement_id = p_agreement and q.deleted_at is null and q.status = 'open' order by q.due_date loop
      exit when v_free <= 0;
      if d.owed > 0 then
        v_take := least(v_free, d.owed);
        insert into public.rental_payment_allocations (user_id, payment_id, due_id, amount) values (p.user_id, p.id, d.id, v_take);
        v_free := v_free - v_take;
      end if;
    end loop;
  end loop;
  return n;
end;
$$;

-- ================================================================ who may call what

do $$
declare f text;
begin
  -- Internal and service-role only.
  foreach f in array array['portal_customer_json(uuid)', 'portal_owns_rent_payment(uuid, uuid)', 'portal_owner_contact(uuid)', 'portal_rent_snapshot(uuid)', 'portal_loan_snapshot(uuid)',
    'portal_notice(uuid, text, text, text, text, text)', 'customer_log(uuid, text, text, uuid)', 'customer_invite_open(text)', 'customer_invite_inspect(text)', 'customer_invite_claim(text)',
    'customer_invite_release(uuid)', 'customer_invite_finish(uuid, uuid)', 'consume_portal_try(text, int)', 'customer_login_emails(text)', 'customer_blocked_reason(text, text)', 'customer_forgot(text)',
    'customer_status_apply(uuid, uuid, text, text)', 'customer_end_sessions(uuid)', 'portal_job_claim()', 'portal_reminder_batch(uuid, int)', 'portal_dues_add(uuid, jsonb)', 'push_result(uuid, int)',
    'customer_login_removed()', 'portal_void_receipt()', 'portal_payment_notice()', 'customer_code_hash(text)', 'portal_assert_owner()', 'portal_fail(text, text)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- Signed-in users; each function decides from auth.uid().
  foreach f in array array['is_portal_owner()', 'portal_data()', 'portal_set_prefs(boolean, boolean, boolean)', 'portal_receipt(text, uuid)', 'customer_accept_invite(text)', 'customer_view(uuid)',
    'customers_overview()', 'customer_save(jsonb)', 'customer_invite(uuid)', 'customer_invite_shared(uuid, text)', 'customer_activity(uuid)', 'portal_settings_save(jsonb)', 'portal_owner_set(uuid, boolean)', 'portal_owner_ids()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- Needed by every request.
  foreach f in array array['portal_request_check()', 'portal_blocked()', 'portal_blocked_info()'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end $$;

-- ================================================================ switch on

alter role authenticator set pgrst.db_pre_request = 'public.portal_request_check';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

create or replace function public.portal_run_reminders()
returns void
language plpgsql security definer set search_path = '' as $$
declare base text;
begin
  if not exists (select 1 from public.customer_profiles where status = 'active') then return; end if;
  begin
    base := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  exception when others then base := null;
  end;
  perform net.http_post(url := coalesce(base, 'https://qtfhahmvycvyrhjjwfss.supabase.co') || '/functions/v1/portal-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 30000);
end;
$$;
revoke execute on function public.portal_run_reminders() from public, anon, authenticated;
select cron.schedule('nexora-portal-reminders', '20 * * * *', $$ select public.portal_run_reminders() $$);
