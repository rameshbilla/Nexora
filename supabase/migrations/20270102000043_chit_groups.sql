-- Chit groups: chits the owner RUNS with members (the older chit_funds / chit_installments tables
-- stay as they are: they track chits the user pays into).
--
-- * Members can get a login through the existing customer portal (customer_profiles, one sign-in per
--   person, a third role 'chit'). One login can belong to many groups.
-- * Nobody writes to these tables directly. Every change goes through a function that works out the
--   caller from auth.uid(), checks ownership and writes chit_group_audit. Customers have no table
--   access at all: they read portal_data() and may call two functions (request, withdraw).
-- * A lifting request is only a request. Approving it changes nothing but the request. The official
--   result is a separate record, visible to members once published, one per month.
-- * Money rules (commission, discount, dividend, payout, who may ask) are the group's own `rules`,
--   set and confirmed before activation. Each result keeps the rules and figures it was worked out from.
-- * A group cannot be activated on creation alone: seats filled, rules confirmed, terms written and
--   registration details (or why none are needed) recorded.

-- ================================================================ tables

create table if not exists public.chit_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
  description text not null default '' check (char_length(description) <= 1000),
  chit_value bigint not null check (chit_value > 0 and chit_value <= 100000000000),
  members_count int not null check (members_count between 2 and 200),
  installment bigint not null check (installment > 0 and installment <= 100000000000),
  months int not null check (months between 2 and 200),
  start_date date not null,
  end_date date not null,
  due_day int not null check (due_day between 1 and 31),
  auction_day int not null check (auction_day between 1 and 31),
  rules jsonb not null,
  terms text not null default '' check (char_length(terms) <= 8000),
  foreman_name text not null default '' check (char_length(foreman_name) <= 120),
  reg_status text not null default 'not_provided' check (reg_status in ('not_provided', 'registered', 'exempt')),
  reg_number text not null default '' check (char_length(reg_number) <= 80),
  reg_authority text not null default '' check (char_length(reg_authority) <= 160),
  reg_date date,
  reg_commencement text not null default '' check (char_length(reg_commencement) <= 80),
  reg_note text not null default '' check (char_length(reg_note) <= 1000),
  rules_confirmed_at timestamptz,
  status text not null default 'draft' check (status in ('draft', 'active', 'completed', 'cancelled')),
  status_reason text not null default '' check (char_length(status_reason) <= 300),
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, code),
  check (end_date > start_date)
);

create table if not exists public.chit_group_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.chit_groups (id),
  member_no int not null check (member_no between 1 and 200),
  member_code text not null default '' check (char_length(member_code) <= 20),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 80),
  mobile text not null default '' check (mobile = '' or mobile ~ '^\+[1-9][0-9]{7,14}$'),
  email text not null default '' check (char_length(email) <= 160),
  address text not null default '' check (char_length(address) <= 400),
  joined_on date not null,
  nominee_name text not null default '' check (char_length(nominee_name) <= 80),
  nominee_relation text not null default '' check (char_length(nominee_relation) <= 40),
  nominee_mobile text not null default '' check (char_length(nominee_mobile) <= 20),
  notes text not null default '' check (char_length(notes) <= 1000),
  -- The login that may see this membership.
  customer_id uuid references public.customer_profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (group_id, member_no),
  unique (id, group_id)
);
create unique index if not exists chit_group_members_mobile on public.chit_group_members (group_id, mobile) where mobile <> '';
create unique index if not exists chit_group_members_code on public.chit_group_members (group_id, member_code) where member_code <> '';
create unique index if not exists chit_group_members_customer on public.chit_group_members (group_id, customer_id) where customer_id is not null;
create index if not exists chit_group_members_login on public.chit_group_members (customer_id) where customer_id is not null;
create index if not exists chit_group_members_user on public.chit_group_members (user_id);

-- One row per month, made on activation. selection: 'planned' = the scheme's rotation plan,
-- 'confirmed' = officially confirmed by the admin. Neither is a result.
create table if not exists public.chit_group_cycles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.chit_groups (id),
  month_no int not null check (month_no >= 1),
  month date not null check (extract(day from month) = 1),
  due_date date not null,
  auction_date date not null,
  installment bigint not null check (installment > 0),
  selection text not null default 'none' check (selection in ('none', 'planned', 'confirmed')),
  member_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (group_id, month_no),
  unique (group_id, month),
  unique (id, group_id),
  foreign key (member_id, group_id) references public.chit_group_members (id, group_id),
  check ((selection = 'none') = (member_id is null))
);
create index if not exists chit_group_cycles_user on public.chit_group_cycles (user_id);

-- Money received from a member towards one month. Never edited or deleted: a wrong one is reversed.
create table if not exists public.chit_group_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.chit_groups (id),
  member_id uuid not null,
  cycle_id uuid not null,
  amount bigint not null check (amount > 0),
  paid_on date not null,
  method text not null check (method in ('cash', 'upi', 'bank', 'cheque', 'card', 'other')),
  reference text not null default '' check (char_length(reference) <= 60),
  notes text not null default '' check (char_length(notes) <= 500),
  status text not null default 'active' check (status in ('active', 'reversed')),
  reversed_at timestamptz,
  reversal_reason text not null default '' check (char_length(reversal_reason) <= 300),
  created_at timestamptz not null default now(),
  foreign key (member_id, group_id) references public.chit_group_members (id, group_id),
  foreign key (cycle_id, group_id) references public.chit_group_cycles (id, group_id)
);
create index if not exists chit_group_payments_due on public.chit_group_payments (member_id, cycle_id) where status = 'active';
create index if not exists chit_group_payments_group on public.chit_group_payments (group_id, paid_on desc);
create index if not exists chit_group_payments_user on public.chit_group_payments (user_id);

create table if not exists public.chit_lifting_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.chit_groups (id),
  member_id uuid not null,
  cycle_id uuid not null,
  -- The member's second preference, if they gave one.
  alt_cycle_id uuid,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  remarks text not null default '' check (char_length(remarks) <= 500),
  declaration text not null,
  terms_accepted_at timestamptz not null default now(),
  status text not null default 'submitted' check (status in ('submitted', 'under_review', 'approved', 'rejected', 'waitlisted', 'withdrawn', 'finalized')),
  admin_remarks text not null default '' check (char_length(admin_remarks) <= 500),
  decided_at timestamptz,
  decided_by uuid,
  final_result text check (final_result in ('selected', 'not_selected')),
  requested_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'finalized') = (final_result is not null)),
  foreign key (member_id, group_id) references public.chit_group_members (id, group_id),
  foreign key (cycle_id, group_id) references public.chit_group_cycles (id, group_id),
  foreign key (alt_cycle_id, group_id) references public.chit_group_cycles (id, group_id)
);
create unique index if not exists chit_lifting_requests_once on public.chit_lifting_requests (member_id, cycle_id) where status <> 'withdrawn';
create unique index if not exists chit_lifting_requests_approved on public.chit_lifting_requests (cycle_id) where status = 'approved';
create index if not exists chit_lifting_requests_user on public.chit_lifting_requests (user_id, status, created_at desc);

-- The official result and the payout of a month. One per month, whatever its state.
create table if not exists public.chit_lifting_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.chit_groups (id),
  cycle_id uuid not null unique,
  member_id uuid not null,
  result_date date not null,
  method text not null check (method in ('open_auction', 'sealed_bid', 'rotation', 'draw', 'mutual')),
  discount bigint not null check (discount >= 0),
  commission bigint not null check (commission >= 0),
  dividend_total bigint not null check (dividend_total >= 0),
  dividend_each bigint not null check (dividend_each >= 0),
  dividend_members uuid[] not null default '{}',
  net_payout bigint not null check (net_payout >= 0),
  -- What it was worked out from: value, members sharing, the rules, and what is left over.
  calc jsonb not null,
  remarks text not null default '' check (char_length(remarks) <= 1000),
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  version int not null default 1,
  correction_reason text not null default '' check (char_length(correction_reason) <= 300),
  corrected_at timestamptz,
  payout_status text not null default 'pending' check (payout_status in ('pending', 'paid')),
  payout_date date,
  payout_method text not null default '' check (payout_method in ('', 'cash', 'upi', 'bank', 'cheque', 'card', 'other')),
  payout_reference text not null default '' check (char_length(payout_reference) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (payout_status = 'pending' or (payout_date is not null and payout_method <> '')),
  foreign key (member_id, group_id) references public.chit_group_members (id, group_id),
  foreign key (cycle_id, group_id) references public.chit_group_cycles (id, group_id)
);
create index if not exists chit_lifting_results_group on public.chit_lifting_results (group_id, status);
create index if not exists chit_lifting_results_user on public.chit_lifting_results (user_id);

-- Append-only. No foreign key to the group, so deleting a draft keeps its history.
create table if not exists public.chit_group_audit (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null,
  entity text not null check (entity in ('group', 'member', 'month', 'payment', 'request', 'result', 'payout')),
  entity_id uuid,
  action text not null check (char_length(action) <= 40),
  detail text not null default '' check (char_length(detail) <= 500),
  previous_status text,
  new_status text,
  old_row jsonb,
  new_row jsonb,
  actor_id uuid,
  actor_kind text not null check (actor_kind in ('admin', 'customer')),
  created_at timestamptz not null default now()
);
create index if not exists chit_group_audit_group on public.chit_group_audit (group_id, id desc);
create index if not exists chit_group_audit_user on public.chit_group_audit (user_id);

do $$
declare t text;
begin
  foreach t in array array['chit_groups', 'chit_group_members', 'chit_group_cycles', 'chit_group_payments', 'chit_lifting_requests', 'chit_lifting_results', 'chit_group_audit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    -- The owner's own rows, for the data export. Customers are never user_id here.
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('grant select on public.%I to authenticated, service_role', t);
    if t in ('chit_groups', 'chit_group_members', 'chit_group_cycles', 'chit_lifting_requests', 'chit_lifting_results') then
      execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
      execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    end if;
  end loop;
end $$;

-- ================================================================ the portal learns a third role

alter table public.customer_profiles drop constraint if exists customer_profiles_roles_check;
alter table public.customer_profiles add constraint customer_profiles_roles_check check (cardinality(roles) between 1 and 3 and roles <@ array['tenant', 'borrower', 'chit']);
alter table public.customer_profiles add column if not exists notify_chit boolean not null default true;
alter table public.payment_receipts drop constraint if exists payment_receipts_kind_check;
alter table public.payment_receipts add constraint payment_receipts_kind_check check (kind in ('rent', 'loan', 'chit'));
alter table public.customer_notices drop constraint if exists customer_notices_kind_check;
alter table public.customer_notices add constraint customer_notices_kind_check check (kind in ('rent_upcoming', 'rent_due', 'rent_overdue', 'loan_upcoming', 'loan_due', 'loan_overdue',
  'payment_received', 'payment_reversed', 'account', 'chit_upcoming', 'chit_due', 'chit_overdue', 'chit_lifting', 'chit_assigned', 'chit_request', 'chit_result'));

-- ================================================================ rules and sums

create or replace function public.chit_today()
returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date; $$;

-- Checks the group's rules and returns them with every key present. Nothing is guessed: a missing
-- money rule is an error, not a default.
create or replace function public.chit_rules_clean(r jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  o jsonb;
  v_ask constant text := 'Choose every money rule of the scheme: ';
begin
  if coalesce(r ->> 'scheme_type', '') not in ('auction', 'rotation', 'draw', 'custom') then perform public.portal_fail('PT422', v_ask || 'how the member is chosen.'); end if;
  if coalesce(r ->> 'discount_method', '') not in ('none', 'bid', 'fixed') then perform public.portal_fail('PT422', v_ask || 'the discount.'); end if;
  if coalesce(r ->> 'commission_type', '') not in ('none', 'percent', 'fixed') then perform public.portal_fail('PT422', v_ask || 'the foreman''s commission.'); end if;
  if coalesce(r ->> 'dividend_method', '') not in ('none', 'after_commission', 'full_discount', 'manual') then perform public.portal_fail('PT422', v_ask || 'the dividend.'); end if;
  if coalesce(r ->> 'dividend_to', '') not in ('all', 'not_lifted') then perform public.portal_fail('PT422', v_ask || 'who shares the dividend.'); end if;
  if coalesce(r ->> 'dividend_use', '') not in ('same_month', 'next_month', 'paid_separately') then perform public.portal_fail('PT422', v_ask || 'how the dividend is given.'); end if;
  if coalesce(r ->> 'payout_method', '') not in ('less_discount', 'less_discount_commission', 'manual') then perform public.portal_fail('PT422', v_ask || 'the payout.'); end if;
  o := jsonb_build_object(
    'scheme_type', r ->> 'scheme_type', 'discount_method', r ->> 'discount_method',
    'discount_amount', case when r ->> 'discount_method' = 'fixed' then (r ->> 'discount_amount')::bigint else 0 end,
    'commission_type', r ->> 'commission_type',
    'commission_bps', case when r ->> 'commission_type' = 'percent' then (r ->> 'commission_bps')::int else 0 end,
    'commission_amount', case when r ->> 'commission_type' = 'fixed' then (r ->> 'commission_amount')::bigint else 0 end,
    'dividend_method', r ->> 'dividend_method', 'dividend_to', r ->> 'dividend_to', 'dividend_use', r ->> 'dividend_use', 'payout_method', r ->> 'payout_method',
    'round_to', coalesce((r ->> 'round_to')::int, 100), 'max_discount_bps', (r ->> 'max_discount_bps')::int,
    'allow_mismatch', coalesce((r ->> 'allow_mismatch')::boolean, false),
    'once', coalesce((r ->> 'once')::boolean, true), 'no_overdue', coalesce((r ->> 'no_overdue')::boolean, false), 'min_paid', coalesce((r ->> 'min_paid')::int, 0),
    'cutoff_days', coalesce((r ->> 'cutoff_days')::int, 0), 'current_month', coalesce((r ->> 'current_month')::boolean, false), 'grace_days', coalesce((r ->> 'grace_days')::int, 0),
    'note', left(btrim(coalesce(r ->> 'note', '')), 1000));
  if o ->> 'commission_type' = 'percent' and coalesce((o ->> 'commission_bps')::int, 0) not between 1 and 5000 then perform public.portal_fail('PT422', 'Enter the commission as a percentage of the chit value.'); end if;
  if o ->> 'commission_type' = 'fixed' and coalesce((o ->> 'commission_amount')::bigint, 0) <= 0 then perform public.portal_fail('PT422', 'Enter the commission amount.'); end if;
  if o ->> 'discount_method' = 'fixed' and coalesce((o ->> 'discount_amount')::bigint, 0) <= 0 then perform public.portal_fail('PT422', 'Enter the fixed discount.'); end if;
  if (o ->> 'round_to')::int not in (1, 100, 1000) or (o ->> 'max_discount_bps')::int not between 1 and 10000 or (o ->> 'min_paid')::int not between 0 and 200
     or (o ->> 'cutoff_days')::int not between 0 and 60 or (o ->> 'grace_days')::int not between 0 and 60 then
    perform public.portal_fail('PT422', 'Some rule values are out of range.');
  end if;
  return o;
end;
$$;

-- One month's figures from the group's rules. p_div / p_pay are used only where the rule is 'manual'.
create or replace function public.chit_calc(p_value bigint, p_sharing int, p_discount bigint, p_rules jsonb, p_div bigint, p_pay bigint)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_comm bigint := case p_rules ->> 'commission_type' when 'percent' then round(p_value::numeric * (p_rules ->> 'commission_bps')::int / 10000)::bigint when 'fixed' then (p_rules ->> 'commission_amount')::bigint else 0 end;
  v_round bigint := (p_rules ->> 'round_to')::bigint;
  v_pool bigint; v_each bigint; v_pay bigint; v_left bigint;
begin
  if p_discount is null or p_discount < 0 or p_discount >= p_value then perform public.portal_fail('PT422', 'The discount must be less than the chit value.'); end if;
  if p_rules ->> 'discount_method' = 'none' and p_discount <> 0 then perform public.portal_fail('PT422', 'This scheme has no discount.'); end if;
  if p_rules ->> 'discount_method' = 'fixed' and p_discount <> (p_rules ->> 'discount_amount')::bigint then perform public.portal_fail('PT422', 'The discount of this scheme is fixed.'); end if;
  if (p_rules ->> 'max_discount_bps') is not null and p_discount::numeric * 10000 > p_value::numeric * (p_rules ->> 'max_discount_bps')::int then
    perform public.portal_fail('PT422', 'The discount is above this scheme''s limit.');
  end if;
  if p_rules ->> 'dividend_method' = 'manual' then
    if p_div is null or p_div < 0 then perform public.portal_fail('PT422', 'Enter the dividend for each member.'); end if;
    v_each := p_div;
  elsif p_rules ->> 'dividend_method' = 'none' or p_sharing = 0 then
    v_each := 0;
  else
    v_pool := p_discount - case when p_rules ->> 'dividend_method' = 'after_commission' then v_comm else 0 end;
    if v_pool < 0 then perform public.portal_fail('PT422', 'The discount is less than the foreman''s commission, so these rules give no dividend. Check the bid or the rules.'); end if;
    v_each := (v_pool / p_sharing) / v_round * v_round;
  end if;
  v_pay := case p_rules ->> 'payout_method' when 'less_discount' then p_value - p_discount when 'less_discount_commission' then p_value - p_discount - v_comm else p_pay end;
  if v_pay is null or v_pay < 0 then perform public.portal_fail('PT422', 'Enter the amount paid to the member.'); end if;
  v_left := p_value - v_pay - v_comm - v_each * p_sharing;
  if v_left < 0 then perform public.portal_fail('PT422', 'Payout, commission and dividends add up to more than the chit value.'); end if;
  return jsonb_build_object('value', p_value, 'sharing', p_sharing, 'discount', p_discount, 'commission', v_comm, 'dividend_each', v_each, 'dividend_total', v_each * p_sharing,
    'net_payout', v_pay, 'left_over', v_left, 'rules', p_rules);
end;
$$;

-- Dividend that reduces one member's instalment for one month (published results only).
create or replace function public.chit_month_dividend(p_member uuid, p_cycle uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(r.dividend_each), 0)::bigint
  from public.chit_group_cycles c
  join public.chit_group_cycles f on f.group_id = c.group_id
  join public.chit_lifting_results r on r.cycle_id = f.id and r.status = 'published' and p_member = any (r.dividend_members)
  where c.id = p_cycle and ((r.calc #>> '{rules,dividend_use}' = 'same_month' and f.id = c.id) or (r.calc #>> '{rules,dividend_use}' = 'next_month' and f.month_no = c.month_no - 1));
$$;
create or replace function public.chit_month_due(p_member uuid, p_cycle uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select greatest(0, c.installment - public.chit_month_dividend(p_member, p_cycle)) from public.chit_group_cycles c where c.id = p_cycle;
$$;
create or replace function public.chit_month_paid(p_member uuid, p_cycle uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0)::bigint from public.chit_group_payments where member_id = p_member and cycle_id = p_cycle and status = 'active';
$$;

-- Why this member may not ask for ('ask'), be approved for ('approve') or be confirmed for
-- ('confirm') this month; null = may.
create or replace function public.chit_block(p_member uuid, p_cycle uuid, p_for text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  c public.chit_group_cycles; g public.chit_groups; r jsonb; d date := public.chit_today(); n int;
begin
  select * into c from public.chit_group_cycles where id = p_cycle;
  select * into g from public.chit_groups where id = c.group_id;
  r := g.rules;
  if g.status <> 'active' then return 'This chit group is not active.'; end if;
  if exists (select 1 from public.chit_lifting_results where cycle_id = c.id and status = 'published') then return 'The result of this month is final.'; end if;
  if c.selection = 'confirmed' and (p_for = 'ask' or (p_for = 'approve' and c.member_id <> p_member)) then return 'This month is already allotted.'; end if;
  if c.month < date_trunc('month', d)::date then return 'This month is over.'; end if;
  if p_for = 'ask' then
    if c.month = date_trunc('month', d)::date and not (r ->> 'current_month')::boolean then return 'Requests for the current month are closed.'; end if;
    if d > c.auction_date - (r ->> 'cutoff_days')::int then return 'Requests closed on ' || to_char(c.auction_date - (r ->> 'cutoff_days')::int, 'DD Mon YYYY') || '.'; end if;
  end if;
  if (r ->> 'once')::boolean and exists (select 1 from public.chit_lifting_results where group_id = g.id and member_id = p_member and status = 'published') then return 'Already lifted in this group.'; end if;
  if (r ->> 'min_paid')::int > 0 then
    select count(*) into n from public.chit_group_cycles q where q.group_id = g.id and public.chit_month_paid(p_member, q.id) > 0 and public.chit_month_paid(p_member, q.id) >= public.chit_month_due(p_member, q.id);
    if n < (r ->> 'min_paid')::int then return 'At least ' || (r ->> 'min_paid') || ' instalments must be paid first (' || n || ' paid).'; end if;
  end if;
  if (r ->> 'no_overdue')::boolean and exists (select 1 from public.chit_group_cycles q where q.group_id = g.id and q.due_date + (r ->> 'grace_days')::int < d
      and public.chit_month_paid(p_member, q.id) < public.chit_month_due(p_member, q.id)) then return 'Overdue instalments must be paid first.'; end if;
  return null;
end;
$$;

-- ================================================================ helpers

create or replace function public.chit_log(p_group uuid, p_entity text, p_id uuid, p_action text, p_detail text default '', p_prev text default null, p_new text default null, p_old jsonb default null, p_row jsonb default null, p_kind text default 'admin')
returns void language sql security definer set search_path = '' as $$
  insert into public.chit_group_audit (user_id, group_id, entity, entity_id, action, detail, previous_status, new_status, old_row, new_row, actor_id, actor_kind)
  select g.user_id, g.id, p_entity, p_id, p_action, left(coalesce(p_detail, ''), 500), p_prev, p_new, p_old, p_row, auth.uid(), p_kind from public.chit_groups g where g.id = p_group;
$$;

-- The caller's own group, locked so two changes to one group never cross.
create or replace function public.chit_own(p_group uuid)
returns public.chit_groups language plpgsql security definer set search_path = '' as $$
declare g public.chit_groups;
begin
  perform public.portal_assert_owner();
  select * into g from public.chit_groups where id = p_group and user_id = auth.uid() for update;
  if g.id is null then perform public.portal_fail('PT404', 'That chit group was not found.'); end if;
  return g;
end;
$$;

-- Tells members with a login (all of them, or one).
create or replace function public.chit_tell(p_group uuid, p_member uuid, p_kind text, p_key text, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select m.customer_id from public.chit_group_members m where m.group_id = p_group and m.customer_id is not null and (p_member is null or m.id = p_member) loop
    perform public.portal_notice(r.customer_id, p_kind, p_key || ':' || r.customer_id, left(p_title, 120), left(p_body, 300), p_link);
  end loop;
exception when others then
  raise warning 'chit notice skipped: %', sqlerrm; -- never blocks the change itself
end;
$$;

-- ================================================================ owner: groups

create or replace function public.chit_group_save(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  g public.chit_groups; n public.chit_groups;
  v_code text := upper(btrim(coalesce(p ->> 'code', '')));
  v_rules jsonb;
begin
  perform public.portal_assert_owner();
  if v_id is not null then
    g := public.chit_own(v_id);
    if g.status in ('completed', 'cancelled') then perform public.portal_fail('PT409', 'This group is closed and can no longer be changed.'); end if;
  end if;
  if btrim(coalesce(p ->> 'name', '')) = '' then perform public.portal_fail('PT422', 'Enter the group name.'); end if;
  -- Once active, the agreed terms are fixed: only the name, description and registration details change.
  if g.status = 'active' then
    update public.chit_groups set name = btrim(p ->> 'name'), description = btrim(coalesce(p ->> 'description', '')), foreman_name = btrim(coalesce(p ->> 'foreman_name', '')),
      reg_number = btrim(coalesce(p ->> 'reg_number', '')), reg_authority = btrim(coalesce(p ->> 'reg_authority', '')), reg_date = nullif(p ->> 'reg_date', '')::date,
      reg_commencement = btrim(coalesce(p ->> 'reg_commencement', '')), reg_note = btrim(coalesce(p ->> 'reg_note', '')) where id = v_id returning * into n;
    if (n.reg_status = 'registered' and (n.reg_number = '' or n.reg_authority = '' or n.reg_date is null)) or (n.reg_status = 'exempt' and char_length(n.reg_note) < 10) then
      perform public.portal_fail('PT422', 'An active group keeps its registration details.');
    end if;
    perform public.chit_log(v_id, 'group', v_id, 'edited', '', null, null, to_jsonb(g), to_jsonb(n));
    return v_id;
  end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{1,19}$' then perform public.portal_fail('PT422', 'The group code needs 2 to 20 letters, numbers or dashes.'); end if;
  if exists (select 1 from public.chit_groups where user_id = auth.uid() and code = v_code and id is distinct from v_id) then perform public.portal_fail('PT409', 'The group code ' || v_code || ' is already used.'); end if;
  v_rules := public.chit_rules_clean(p -> 'rules');
  n.id := coalesce(v_id, gen_random_uuid());
  insert into public.chit_groups as t (id, user_id, name, code, description, chit_value, members_count, installment, months, start_date, end_date, due_day, auction_day, rules, terms, foreman_name,
    reg_status, reg_number, reg_authority, reg_date, reg_commencement, reg_note)
  values (n.id, auth.uid(), btrim(p ->> 'name'), v_code, btrim(coalesce(p ->> 'description', '')), (p ->> 'chit_value')::bigint, (p ->> 'members_count')::int, (p ->> 'installment')::bigint, (p ->> 'months')::int,
    (p ->> 'start_date')::date, ((p ->> 'start_date')::date + make_interval(months => (p ->> 'months')::int) - interval '1 day')::date, (p ->> 'due_day')::int, (p ->> 'auction_day')::int, v_rules, btrim(coalesce(p ->> 'terms', '')),
    btrim(coalesce(p ->> 'foreman_name', '')), coalesce(p ->> 'reg_status', 'not_provided'), btrim(coalesce(p ->> 'reg_number', '')), btrim(coalesce(p ->> 'reg_authority', '')), nullif(p ->> 'reg_date', '')::date,
    btrim(coalesce(p ->> 'reg_commencement', '')), btrim(coalesce(p ->> 'reg_note', '')))
  on conflict (id) do update set name = excluded.name, code = excluded.code, description = excluded.description, chit_value = excluded.chit_value, members_count = excluded.members_count,
    installment = excluded.installment, months = excluded.months, start_date = excluded.start_date, end_date = excluded.end_date, due_day = excluded.due_day, auction_day = excluded.auction_day, rules = excluded.rules,
    terms = excluded.terms, foreman_name = excluded.foreman_name, reg_status = excluded.reg_status, reg_number = excluded.reg_number, reg_authority = excluded.reg_authority, reg_date = excluded.reg_date,
    reg_commencement = excluded.reg_commencement, reg_note = excluded.reg_note, rules_confirmed_at = null
  returning * into n;
  if exists (select 1 from public.chit_group_members where group_id = n.id and member_no > n.members_count) then perform public.portal_fail('PT409', 'There are already more members than that. Remove them first.'); end if;
  perform public.chit_log(n.id, 'group', n.id, case when v_id is null then 'created' else 'edited' end, n.name, g.status, n.status, case when v_id is not null then to_jsonb(g) end, to_jsonb(n));
  return n.id;
end;
$$;

-- What still stops a draft from being activated. Empty = ready.
create or replace function public.chit_activation_blocks(g public.chit_groups)
returns text[] language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when (select count(*) from public.chit_group_members m where m.group_id = g.id) <> g.members_count
      then 'Add all ' || g.members_count || ' members (' || (select count(*) from public.chit_group_members m where m.group_id = g.id) || ' added).' end,
    case when g.installment * g.members_count <> g.chit_value and not (g.rules ->> 'allow_mismatch')::boolean then 'Members × monthly instalment must equal the chit value, or allow a different plan in the rules.' end,
    case when g.months <> g.members_count and not (g.rules ->> 'allow_mismatch')::boolean then 'The number of months must equal the number of members, or allow a different plan in the rules.' end,
    case when char_length(g.terms) < 20 then 'Write the terms and conditions.' end,
    case g.reg_status when 'registered' then case when g.reg_number = '' or g.reg_authority = '' or g.reg_date is null then 'Enter the registration number, authority and date.' end
      when 'exempt' then case when char_length(g.reg_note) < 10 then 'Say why this group needs no registration.' end
      else 'Record the registration details, or why none are needed.' end], null);
$$;

create or replace function public.chit_group_set_status(p_group uuid, p_status text, p_reason text default '', p_confirmed boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.chit_groups := public.chit_own(p_group); v text[]; v_reason text := left(btrim(coalesce(p_reason, '')), 300);
begin
  if p_status = 'active' then
    if g.status <> 'draft' then perform public.portal_fail('PT409', 'Only a draft can be activated.'); end if;
    v := public.chit_activation_blocks(g);
    if cardinality(v) > 0 then perform public.portal_fail('PT422', array_to_string(v, ' ')); end if;
    if not coalesce(p_confirmed, false) then perform public.portal_fail('PT422', 'Confirm that the rules are final and the legal requirements were checked.'); end if;
    insert into public.chit_group_cycles (user_id, group_id, month_no, month, due_date, auction_date, installment)
    select g.user_id, g.id, i, m.first,
      greatest(g.start_date, m.first + least(g.due_day, m.days) - 1), greatest(g.start_date, m.first + least(g.auction_day, m.days) - 1), g.installment
    from generate_series(1, g.months) i cross join lateral (
      select f.first, extract(day from f.first + interval '1 month' - interval '1 day')::int as days
      from (select (date_trunc('month', g.start_date) + make_interval(months => i - 1))::date as first) f) m;
  elsif p_status = 'completed' then
    if g.status <> 'active' then perform public.portal_fail('PT409', 'Only an active group can be completed.'); end if;
    if exists (select 1 from public.chit_group_cycles c where c.group_id = g.id and not exists (select 1 from public.chit_lifting_results r where r.cycle_id = c.id and r.status = 'published')) then
      perform public.portal_fail('PT409', 'Publish the result of every month first.');
    end if;
  elsif p_status = 'cancelled' then
    if g.status not in ('draft', 'active') then perform public.portal_fail('PT409', 'This group is already closed.'); end if;
    if char_length(v_reason) < 5 then perform public.portal_fail('PT422', 'Give a reason for cancelling.'); end if;
  else
    perform public.portal_fail('PT422', 'Unknown status.');
  end if;
  update public.chit_groups set status = p_status, status_reason = v_reason,
    activated_at = case when p_status = 'active' then now() else activated_at end, rules_confirmed_at = case when p_status = 'active' then now() else rules_confirmed_at end where id = g.id;
  perform public.chit_log(g.id, 'group', g.id, 'status', v_reason, g.status, p_status, null, case when p_status = 'active' then jsonb_build_object('rules', g.rules, 'terms', g.terms) end);
  if p_status = 'active' then
    perform public.chit_tell(g.id, null, 'chit_assigned', 'chitin:' || g.id, 'You are in a chit group', g.name || ' has started. Open Nexora to see your instalments.', '/portal/chits/' || g.id);
  end if;
end;
$$;

create or replace function public.chit_group_delete(p_group uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.chit_groups := public.chit_own(p_group);
begin
  if g.status <> 'draft' then perform public.portal_fail('PT409', 'Only a draft can be deleted. Records of a group that started are kept.'); end if;
  perform public.chit_log(g.id, 'group', g.id, 'deleted', g.name, g.status, null, to_jsonb(g));
  delete from public.chit_group_members where group_id = g.id;
  delete from public.chit_groups where id = g.id;
end;
$$;

-- ================================================================ owner: members

create or replace function public.chit_member_save(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  o public.chit_group_members; n public.chit_group_members; g public.chit_groups;
  v_name text := btrim(coalesce(p ->> 'full_name', '')); v_mobile text := btrim(coalesce(p ->> 'mobile', '')); v_no int := nullif(p ->> 'member_no', '')::int; v_taken text;
begin
  perform public.portal_assert_owner();
  if v_id is not null then
    select * into o from public.chit_group_members where id = v_id and user_id = auth.uid();
    if o.id is null then perform public.portal_fail('PT404', 'That member was not found.'); end if;
  end if;
  g := public.chit_own(coalesce(o.group_id, (p ->> 'group_id')::uuid));
  if g.status in ('completed', 'cancelled') then perform public.portal_fail('PT409', 'This group is closed and can no longer be changed.'); end if;
  if v_id is null and g.status <> 'draft' then perform public.portal_fail('PT409', 'Members can only be added before the group starts.'); end if;
  if v_name = '' then perform public.portal_fail('PT422', 'Enter the member''s name.'); end if;
  if v_mobile <> '' and v_mobile !~ '^\+[1-9][0-9]{7,14}$' then perform public.portal_fail('PT422', 'Enter a valid mobile number for ' || v_name || '.'); end if;
  if v_id is not null and g.status <> 'draft' then v_no := o.member_no; end if;
  if v_no is null then
    select min(i) into v_no from generate_series(1, g.members_count) i where not exists (select 1 from public.chit_group_members m where m.group_id = g.id and m.member_no = i);
    if v_no is null then perform public.portal_fail('PT409', 'All ' || g.members_count || ' seats of this group are filled.'); end if;
  end if;
  if v_no not between 1 and g.members_count then perform public.portal_fail('PT422', 'Member numbers of this group go from 1 to ' || g.members_count || '.'); end if;
  select full_name into v_taken from public.chit_group_members where group_id = g.id and id is distinct from v_id and member_no = v_no;
  if v_taken is not null then perform public.portal_fail('PT409', 'Member number ' || v_no || ' belongs to ' || v_taken || '.'); end if;
  select full_name into v_taken from public.chit_group_members where group_id = g.id and id is distinct from v_id and mobile <> '' and mobile = v_mobile;
  if v_taken is not null then perform public.portal_fail('PT409', v_taken || ' is already in this group with that mobile number.'); end if;
  n.id := coalesce(v_id, gen_random_uuid());
  insert into public.chit_group_members (id, user_id, group_id, member_no, member_code, full_name, mobile, email, address, joined_on, nominee_name, nominee_relation, nominee_mobile, notes)
  values (n.id, g.user_id, g.id, v_no, coalesce(nullif(upper(btrim(coalesce(p ->> 'member_code', ''))), ''), g.code || '-' || lpad(v_no::text, 2, '0')), v_name, v_mobile, lower(btrim(coalesce(p ->> 'email', ''))), btrim(coalesce(p ->> 'address', '')),
    case when v_id is not null and g.status <> 'draft' then o.joined_on else coalesce(nullif(p ->> 'joined_on', '')::date, public.chit_today()) end,
    btrim(coalesce(p ->> 'nominee_name', '')), btrim(coalesce(p ->> 'nominee_relation', '')), btrim(coalesce(p ->> 'nominee_mobile', '')), btrim(coalesce(p ->> 'notes', '')))
  on conflict (id) do update set member_no = excluded.member_no, member_code = excluded.member_code, full_name = excluded.full_name, mobile = excluded.mobile, email = excluded.email, address = excluded.address,
    joined_on = excluded.joined_on, nominee_name = excluded.nominee_name, nominee_relation = excluded.nominee_relation, nominee_mobile = excluded.nominee_mobile, notes = excluded.notes
  returning * into n;
  perform public.chit_log(g.id, 'member', n.id, case when v_id is null then 'added' else 'edited' end, n.member_no || '. ' || n.full_name, null, null, case when v_id is not null then to_jsonb(o) end, to_jsonb(n));
  return n.id;
end;
$$;

-- All or nothing: one bad row adds nobody.
create or replace function public.chit_members_import(p_group uuid, p_rows jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  perform public.chit_own(p_group);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 200 then perform public.portal_fail('PT422', 'Import between 1 and 200 members.'); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    perform public.chit_member_save((r - 'id') || jsonb_build_object('group_id', p_group));
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.chit_member_remove(p_member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.chit_group_members; g public.chit_groups;
begin
  perform public.portal_assert_owner();
  select * into m from public.chit_group_members where id = p_member and user_id = auth.uid();
  if m.id is null then perform public.portal_fail('PT404', 'That member was not found.'); end if;
  g := public.chit_own(m.group_id);
  if g.status <> 'draft' then perform public.portal_fail('PT409', 'Members cannot be removed once the group has started. Their records are kept.'); end if;
  delete from public.chit_group_members where id = m.id;
  perform public.chit_log(g.id, 'member', m.id, 'removed', m.member_no || '. ' || m.full_name, null, null, to_jsonb(m));
end;
$$;

-- Gives a member a login: links the customer who already has this mobile number (so nobody gets
-- two accounts), or makes a new one. The sign-in link and password are the portal's own.
create or replace function public.chit_member_login(p_member uuid, p_username text default null, p_customer uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.chit_group_members; g public.chit_groups; c public.customer_profiles; v_taken text;
begin
  perform public.portal_assert_owner();
  select * into m from public.chit_group_members where id = p_member and user_id = auth.uid();
  if m.id is null then perform public.portal_fail('PT404', 'That member was not found.'); end if;
  g := public.chit_own(m.group_id);
  if p_customer is not null then
    select * into c from public.customer_profiles where id = p_customer and user_id = auth.uid() and status <> 'deactivated';
    if c.id is null then perform public.portal_fail('PT404', 'That customer was not found.'); end if;
  else
    if m.mobile = '' then perform public.portal_fail('PT422', 'Add the member''s mobile number first.'); end if;
    select * into c from public.customer_profiles where user_id = auth.uid() and mobile = m.mobile and status <> 'deactivated';
  end if;
  if c.id is null then
    if coalesce(btrim(p_username), '') = '' then perform public.portal_fail('PT422', 'Choose a username.'); end if;
    c.id := public.customer_save(jsonb_build_object('full_name', m.full_name, 'mobile', m.mobile, 'email', m.email, 'username', p_username, 'roles', jsonb_build_array('chit')));
  else
    select full_name into v_taken from public.chit_group_members where group_id = g.id and customer_id = c.id and id <> m.id;
    if v_taken is not null then perform public.portal_fail('PT409', 'This login already belongs to ' || v_taken || ' in this group.'); end if;
    if not 'chit' = any (c.roles) then
      update public.customer_profiles set roles = array(select unnest(c.roles || array['chit']) order by 1) where id = c.id;
      perform public.customer_log(c.id, 'edited', 'roles: chit member added');
    end if;
  end if;
  update public.chit_group_members set customer_id = c.id where id = m.id;
  perform public.chit_log(g.id, 'member', m.id, 'login linked', m.full_name);
  if g.status = 'active' then
    perform public.chit_tell(g.id, m.id, 'chit_assigned', 'chitin:' || g.id, 'You are in a chit group', g.name || '. Open Nexora to see your instalments.', '/portal/chits/' || g.id);
  end if;
  return c.id;
end;
$$;

create or replace function public.chit_member_unlink(p_member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.chit_group_members;
begin
  perform public.portal_assert_owner();
  select * into m from public.chit_group_members where id = p_member and user_id = auth.uid() for update;
  if m.id is null then perform public.portal_fail('PT404', 'That member was not found.'); end if;
  update public.chit_group_members set customer_id = null where id = m.id;
  perform public.chit_log(m.group_id, 'member', m.id, 'login unlinked', m.full_name);
end;
$$;

-- ================================================================ owner: money in

-- The phone makes the id, so a payment sent twice is saved once.
create or replace function public.chit_payment_save(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.chit_group_members; c public.chit_group_cycles; g public.chit_groups; v_id uuid := (p ->> 'id')::uuid; v_amount bigint := (p ->> 'amount')::bigint; v_left bigint; v_on date := (p ->> 'paid_on')::date; n public.chit_group_payments;
begin
  perform public.portal_assert_owner();
  select * into m from public.chit_group_members where id = (p ->> 'member_id')::uuid and user_id = auth.uid();
  if m.id is null then perform public.portal_fail('PT404', 'That member was not found.'); end if;
  g := public.chit_own(m.group_id);
  select * into n from public.chit_group_payments where id = v_id;
  if n.id is not null then
    if n.user_id = auth.uid() and n.member_id = m.id and n.amount = v_amount then return n.id; end if;
    perform public.portal_fail('PT409', 'This payment was already saved.');
  end if;
  select * into c from public.chit_group_cycles where id = (p ->> 'cycle_id')::uuid and group_id = g.id;
  if c.id is null then perform public.portal_fail('PT404', 'That month was not found.'); end if;
  if g.status not in ('active', 'completed') then perform public.portal_fail('PT409', 'Payments can be recorded once the group is active.'); end if;
  if v_amount is null or v_amount <= 0 then perform public.portal_fail('PT422', 'Enter the amount received.'); end if;
  if v_on is null or v_on > public.chit_today() then perform public.portal_fail('PT422', 'The payment date cannot be in the future.'); end if;
  v_left := public.chit_month_due(m.id, c.id) - public.chit_month_paid(m.id, c.id);
  if v_amount > v_left then perform public.portal_fail('PT422', case when v_left <= 0 then 'This month is already fully paid.' else 'That is more than is left for this month. Record the rest against another month.' end); end if;
  insert into public.chit_group_payments (id, user_id, group_id, member_id, cycle_id, amount, paid_on, method, reference, notes)
  values (coalesce(v_id, gen_random_uuid()), g.user_id, g.id, m.id, c.id, v_amount, v_on, p ->> 'method', btrim(coalesce(p ->> 'reference', '')), btrim(coalesce(p ->> 'notes', ''))) returning * into n;
  perform public.chit_log(g.id, 'payment', n.id, 'recorded', m.full_name || ', month ' || c.month_no, null, 'active', null, to_jsonb(n));
  if v_on >= public.chit_today() - 7 then
    perform public.chit_tell(g.id, m.id, 'payment_received', 'paid:' || n.id, 'Chit payment received', 'Your instalment for ' || g.name || ' is recorded. Open Nexora for the receipt.', '/portal/chits/' || g.id || '?tab=payments');
  end if;
  return n.id;
end;
$$;

create or replace function public.chit_payment_reverse(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare y public.chit_group_payments; n public.chit_group_payments; v text := btrim(coalesce(p_reason, ''));
begin
  perform public.portal_assert_owner();
  select * into y from public.chit_group_payments where id = p_payment and user_id = auth.uid() for update;
  if y.id is null then perform public.portal_fail('PT404', 'That payment was not found.'); end if;
  if y.status = 'reversed' then perform public.portal_fail('PT409', 'This payment is already reversed.'); end if;
  if char_length(v) < 3 then perform public.portal_fail('PT422', 'Give a reason for reversing the payment.'); end if;
  update public.chit_group_payments set status = 'reversed', reversed_at = now(), reversal_reason = left(v, 300) where id = y.id returning * into n;
  update public.payment_receipts set status = 'void', status_reason = 'The payment was reversed', status_at = now() where kind = 'chit' and payment_id = y.id and status = 'valid';
  perform public.chit_log(y.group_id, 'payment', y.id, 'reversed', v, 'active', 'reversed', to_jsonb(y), to_jsonb(n));
  perform public.chit_tell(y.group_id, y.member_id, 'payment_reversed', 'undone:' || y.id, 'A chit payment was reversed', 'Its receipt is no longer valid. Open Nexora to see your balance.', '/portal/chits/' || y.group_id || '?tab=payments');
end;
$$;

-- ================================================================ owner: months, requests, results

create or replace function public.chit_cycle_save(p_cycle uuid, p_due date, p_auction date, p_selection text, p_member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.chit_group_cycles; n public.chit_group_cycles; g public.chit_groups; v text;
begin
  perform public.portal_assert_owner();
  select * into c from public.chit_group_cycles where id = p_cycle and user_id = auth.uid();
  if c.id is null then perform public.portal_fail('PT404', 'That month was not found.'); end if;
  g := public.chit_own(c.group_id);
  if g.status <> 'active' then perform public.portal_fail('PT409', 'This chit group is not active.'); end if;
  if exists (select 1 from public.chit_lifting_results where cycle_id = c.id and status = 'published') then perform public.portal_fail('PT409', 'The result of this month is published. Correct the result instead.'); end if;
  if p_due is null or p_auction is null or date_trunc('month', p_due)::date not between c.month and (c.month + interval '1 month')::date or date_trunc('month', p_auction)::date <> c.month then
    perform public.portal_fail('PT422', 'Keep the lifting date inside the month, and the due date in it or the next one.');
  end if;
  if p_selection = 'planned' and g.rules ->> 'scheme_type' <> 'rotation' then perform public.portal_fail('PT422', 'Only a rotation scheme has planned members.'); end if;
  if p_selection <> 'none' then
    if not exists (select 1 from public.chit_group_members where id = p_member and group_id = g.id) then perform public.portal_fail('PT422', 'Choose the member.'); end if;
    if (g.rules ->> 'once')::boolean and (exists (select 1 from public.chit_lifting_results where group_id = g.id and member_id = p_member and status = 'published')
        or exists (select 1 from public.chit_group_cycles where group_id = g.id and id <> c.id and member_id = p_member)) then
      perform public.portal_fail('PT409', 'That member already has a month in this group.');
    end if;
    if p_selection = 'confirmed' then
      v := public.chit_block(p_member, c.id, 'confirm');
      if v is not null then perform public.portal_fail('PT409', 'Not eligible: ' || v); end if;
    end if;
  end if;
  update public.chit_group_cycles set due_date = p_due, auction_date = p_auction, selection = p_selection, member_id = case when p_selection = 'none' then null else p_member end where id = c.id returning * into n;
  perform public.chit_log(g.id, 'month', c.id, 'edited', 'Month ' || c.month_no, c.selection, n.selection, to_jsonb(c), to_jsonb(n));
end;
$$;

create or replace function public.chit_request_decide(p_request uuid, p_status text, p_remarks text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare q public.chit_lifting_requests; g public.chit_groups; v text; v_rem text := left(btrim(coalesce(p_remarks, '')), 500); v_label text;
begin
  perform public.portal_assert_owner();
  select * into q from public.chit_lifting_requests where id = p_request and user_id = auth.uid();
  if q.id is null then perform public.portal_fail('PT404', 'That request was not found.'); end if;
  g := public.chit_own(q.group_id);
  select * into q from public.chit_lifting_requests where id = p_request for update;
  if q.status in ('withdrawn', 'finalized') then perform public.portal_fail('PT409', 'This request is closed.'); end if;
  if p_status not in ('under_review', 'approved', 'rejected', 'waitlisted') then perform public.portal_fail('PT422', 'Unknown status.'); end if;
  if p_status = 'rejected' and char_length(v_rem) < 3 then perform public.portal_fail('PT422', 'Give a reason. The member sees it.'); end if;
  if p_status = 'approved' and q.status <> 'approved' then
    v := public.chit_block(q.member_id, q.cycle_id, 'approve');
    if v is not null then perform public.portal_fail('PT409', 'Not eligible: ' || v); end if;
    select m.full_name into v from public.chit_lifting_requests o join public.chit_group_members m on m.id = o.member_id where o.cycle_id = q.cycle_id and o.status = 'approved' and o.id <> q.id;
    if v is not null then perform public.portal_fail('PT409', 'The request of ' || v || ' is already approved for this month.'); end if;
  end if;
  update public.chit_lifting_requests set status = p_status, admin_remarks = v_rem, decided_at = now(), decided_by = auth.uid() where id = q.id;
  perform public.chit_log(g.id, 'request', q.id, 'decided', v_rem, q.status, p_status);
  if q.status <> p_status then
    v_label := case p_status when 'under_review' then 'is under review' when 'approved' then 'is approved' when 'rejected' then 'was not approved' else 'is on the waiting list' end;
    perform public.chit_tell(g.id, q.member_id, 'chit_request', 'chitrq:' || q.id || ':' || (select count(*) from public.chit_group_audit where entity_id = q.id), 'Your lifting request ' || v_label,
      g.name || case when p_status = 'approved' then '. This is not the official result yet.' else '. Open Nexora for details.' end, '/portal/chit-requests');
  end if;
end;
$$;

-- Saves a month's official result as a draft, or corrects a published one (with a reason).
create or replace function public.chit_result_save(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.chit_group_cycles; g public.chit_groups; o public.chit_lifting_results; n public.chit_lifting_results; v_calc jsonb; v_share uuid[];
  v_member uuid := (p ->> 'member_id')::uuid; v_date date := (p ->> 'result_date')::date; v_reason text := btrim(coalesce(p ->> 'reason', '')); v_method text := coalesce(p ->> 'method', '');
begin
  perform public.portal_assert_owner();
  select * into c from public.chit_group_cycles where id = (p ->> 'cycle_id')::uuid and user_id = auth.uid();
  if c.id is null then perform public.portal_fail('PT404', 'That month was not found.'); end if;
  g := public.chit_own(c.group_id);
  select * into o from public.chit_lifting_results where cycle_id = c.id for update;
  if g.status <> 'active' and not (g.status = 'completed' and o.status = 'published') then perform public.portal_fail('PT409', 'This chit group is not active.'); end if;
  if o.status = 'published' and char_length(v_reason) < 5 then perform public.portal_fail('PT422', 'This result is published. Give a reason for the correction.'); end if;
  if not exists (select 1 from public.chit_group_members where id = v_member and group_id = g.id) then perform public.portal_fail('PT422', 'Choose the member.'); end if;
  if v_date is null or v_date > public.chit_today() then perform public.portal_fail('PT422', 'Record the result on or after the day it was decided.'); end if;
  if v_date < g.start_date or v_date < c.month then perform public.portal_fail('PT422', 'The result date is before this month.'); end if;
  if not (case g.rules ->> 'scheme_type' when 'auction' then v_method in ('open_auction', 'sealed_bid') when 'rotation' then v_method = 'rotation' when 'draw' then v_method = 'draw' else v_method in ('open_auction', 'sealed_bid', 'rotation', 'draw', 'mutual') end) then
    perform public.portal_fail('PT422', 'That selection method is not part of this scheme.');
  end if;
  if (g.rules ->> 'once')::boolean and exists (select 1 from public.chit_lifting_results where group_id = g.id and member_id = v_member and cycle_id <> c.id) then
    perform public.portal_fail('PT409', 'That member already lifted in another month of this group.');
  end if;
  v_share := array(select m.id from public.chit_group_members m where m.group_id = g.id and (g.rules ->> 'dividend_to' = 'all' or (m.id <> v_member and not exists (
    select 1 from public.chit_lifting_results r join public.chit_group_cycles q on q.id = r.cycle_id where r.member_id = m.id and r.status = 'published' and q.group_id = g.id and q.month_no < c.month_no))) order by m.member_no);
  v_calc := public.chit_calc(g.chit_value, cardinality(v_share), (p ->> 'discount')::bigint, g.rules, (p ->> 'dividend_each')::bigint, (p ->> 'net_payout')::bigint);
  if o.payout_status = 'paid' and (o.member_id <> v_member or o.net_payout <> (v_calc ->> 'net_payout')::bigint) then perform public.portal_fail('PT409', 'The payout is marked as paid. Set it back to pending before changing the member or amount.'); end if;
  insert into public.chit_lifting_results as t (user_id, group_id, cycle_id, member_id, result_date, method, discount, commission, dividend_total, dividend_each, dividend_members, net_payout, calc, remarks)
  values (g.user_id, g.id, c.id, v_member, v_date, v_method, (v_calc ->> 'discount')::bigint, (v_calc ->> 'commission')::bigint, (v_calc ->> 'dividend_total')::bigint, (v_calc ->> 'dividend_each')::bigint, v_share, (v_calc ->> 'net_payout')::bigint, v_calc, btrim(coalesce(p ->> 'remarks', '')))
  on conflict (cycle_id) do update set member_id = excluded.member_id, result_date = excluded.result_date, method = excluded.method, discount = excluded.discount, commission = excluded.commission, dividend_total = excluded.dividend_total,
    dividend_each = excluded.dividend_each, dividend_members = excluded.dividend_members, net_payout = excluded.net_payout, calc = excluded.calc, remarks = excluded.remarks,
    version = case when t.status = 'published' then t.version + 1 else t.version end, correction_reason = case when t.status = 'published' then left(v_reason, 300) else '' end, corrected_at = case when t.status = 'published' then now() end
  returning * into n;
  perform public.chit_log(g.id, 'result', n.id, case when o.status = 'published' then 'corrected' when o.id is null then 'drafted' else 'edited' end, case when o.status = 'published' then v_reason else 'Month ' || c.month_no end, o.status, n.status, case when o.id is not null then to_jsonb(o) end, to_jsonb(n));
  if n.status = 'published' then
    if (g.rules ->> 'once')::boolean then update public.chit_group_cycles set selection = 'none', member_id = null where group_id = g.id and member_id = n.member_id and id <> c.id; end if;
    update public.chit_group_cycles set selection = 'confirmed', member_id = n.member_id where id = c.id;
    update public.chit_lifting_requests set final_result = case when member_id = n.member_id then 'selected' else 'not_selected' end where cycle_id = c.id and status = 'finalized';
    perform public.chit_tell(g.id, null, 'chit_result', 'chitrs:' || n.id || ':' || n.version, 'A lifting result was corrected', g.name || ', month ' || c.month_no || '. Open Nexora for details.', '/portal/chits/' || g.id || '?tab=history');
  end if;
  return n.id;
end;
$$;

create or replace function public.chit_result_publish(p_result uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.chit_lifting_results; c public.chit_group_cycles; g public.chit_groups; q record;
begin
  perform public.portal_assert_owner();
  select * into r from public.chit_lifting_results where id = p_result and user_id = auth.uid();
  if r.id is null then perform public.portal_fail('PT404', 'That result was not found.'); end if;
  g := public.chit_own(r.group_id);
  select * into r from public.chit_lifting_results where id = p_result for update;
  if r.status = 'published' then perform public.portal_fail('PT409', 'This result is already published.'); end if;
  if g.status <> 'active' then perform public.portal_fail('PT409', 'This chit group is not active.'); end if;
  select * into c from public.chit_group_cycles where id = r.cycle_id;
  -- Months are published in order: who has lifted and the dividends depend on the months before.
  if exists (select 1 from public.chit_group_cycles b where b.group_id = g.id and b.month_no < c.month_no and not exists (select 1 from public.chit_lifting_results x where x.cycle_id = b.id and x.status = 'published')) then
    perform public.portal_fail('PT409', 'Publish the earlier months first.');
  end if;
  -- Worked out again now, in case an earlier month changed since the draft.
  perform public.chit_result_save(jsonb_build_object('cycle_id', r.cycle_id, 'member_id', r.member_id, 'result_date', r.result_date, 'method', r.method, 'discount', r.discount, 'dividend_each', r.dividend_each, 'net_payout', r.net_payout, 'remarks', r.remarks));
  update public.chit_lifting_results set status = 'published', published_at = now() where id = r.id;
  -- In two steps: a planned month elsewhere for this member is released first.
  if (g.rules ->> 'once')::boolean then update public.chit_group_cycles set selection = 'none', member_id = null where group_id = g.id and member_id = r.member_id and id <> c.id; end if;
  update public.chit_group_cycles set selection = 'confirmed', member_id = r.member_id where id = c.id;
  for q in select * from public.chit_lifting_requests where cycle_id = c.id and status in ('submitted', 'under_review', 'approved', 'waitlisted') loop
    update public.chit_lifting_requests set status = 'finalized', final_result = case when q.member_id = r.member_id then 'selected' else 'not_selected' end where id = q.id;
    perform public.chit_log(g.id, 'request', q.id, 'finalized', case when q.member_id = r.member_id then 'selected' else 'not selected' end, q.status, 'finalized');
  end loop;
  perform public.chit_log(g.id, 'result', r.id, 'published', 'Month ' || c.month_no, 'draft', 'published');
  perform public.chit_tell(g.id, null, 'chit_result', 'chitrs:' || r.id || ':' || r.version, 'Lifting result published', g.name || ', month ' || c.month_no || '. Open Nexora to see it.', '/portal/chits/' || g.id || '?tab=history');
end;
$$;

create or replace function public.chit_payout_save(p_result uuid, p_status text, p_date date, p_method text, p_reference text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.chit_lifting_results; n public.chit_lifting_results;
begin
  perform public.portal_assert_owner();
  select * into r from public.chit_lifting_results where id = p_result and user_id = auth.uid() for update;
  if r.id is null then perform public.portal_fail('PT404', 'That result was not found.'); end if;
  if r.status <> 'published' then perform public.portal_fail('PT409', 'Publish the result first.'); end if;
  if p_status = 'paid' and (p_date is null or p_date > public.chit_today() or p_date < r.result_date or coalesce(p_method, '') = '') then perform public.portal_fail('PT422', 'Enter how and when it was paid, on or after the result date.'); end if;
  if p_status not in ('pending', 'paid') then perform public.portal_fail('PT422', 'Unknown status.'); end if;
  update public.chit_lifting_results set payout_status = p_status, payout_date = case when p_status = 'paid' then p_date end, payout_method = case when p_status = 'paid' then p_method else '' end,
    payout_reference = case when p_status = 'paid' then btrim(coalesce(p_reference, '')) else '' end where id = r.id returning * into n;
  perform public.chit_log(r.group_id, 'payout', r.id, 'payout', '', r.payout_status, n.payout_status, to_jsonb(r), to_jsonb(n));
end;
$$;

-- ================================================================ owner: reading

create or replace function public.chit_owner_data()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.portal_assert_owner();
  return coalesce((select jsonb_agg(to_jsonb(g) - 'user_id' || jsonb_build_object(
    'blocks', case when g.status = 'draft' then to_jsonb(public.chit_activation_blocks(g)) else '[]' end,
    'members', coalesce((select jsonb_agg(to_jsonb(m) - 'user_id' || jsonb_build_object('login', (select jsonb_build_object('status', c.status, 'username', c.username, 'code', c.customer_code) from public.customer_profiles c where c.id = m.customer_id)) order by m.member_no) from public.chit_group_members m where m.group_id = g.id), '[]'),
    'cycles', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id' order by c.month_no) from public.chit_group_cycles c where c.group_id = g.id), '[]'),
    'payments', coalesce((select jsonb_agg(to_jsonb(y) - 'user_id' order by y.paid_on desc, y.created_at desc) from public.chit_group_payments y where y.group_id = g.id), '[]'),
    'requests', coalesce((select jsonb_agg(to_jsonb(q) - 'user_id' || jsonb_build_object('block', case when q.status in ('submitted', 'under_review', 'approved', 'waitlisted') then public.chit_block(q.member_id, q.cycle_id, 'approve') end) order by q.created_at desc) from public.chit_lifting_requests q where q.group_id = g.id), '[]'),
    'results', coalesce((select jsonb_agg(to_jsonb(r) - 'user_id') from public.chit_lifting_results r where r.group_id = g.id), '[]')
  ) order by g.created_at desc) from public.chit_groups g where g.user_id = auth.uid()), '[]');
end;
$$;

create or replace function public.chit_group_history(p_group uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.portal_assert_owner();
  return coalesce((select jsonb_agg(x.j order by x.id desc) from (
    select a.id, to_jsonb(a) - 'user_id' || jsonb_build_object('actor', coalesce((select nullif(p.full_name, '') from public.profiles p where p.id = a.actor_id), '')) as j
    from public.chit_group_audit a where a.group_id = p_group and a.user_id = auth.uid() order by a.id desc limit 500) x), '[]');
end;
$$;

-- ================================================================ customer: reading and asking

-- One login's chit memberships. Of other members it holds only what a published result says (name,
-- number, amounts of that month) and a confirmed or planned name for a coming month.
create or replace function public.portal_chit_json(p_customer uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'group', jsonb_build_object('id', g.id, 'name', g.name, 'code', g.code, 'description', g.description, 'chit_value', g.chit_value, 'members_count', g.members_count, 'installment', g.installment, 'months', g.months,
      'start_date', g.start_date, 'end_date', g.end_date, 'due_day', g.due_day, 'auction_day', g.auction_day, 'status', g.status, 'rules', g.rules, 'terms', g.terms, 'foreman_name', g.foreman_name,
      'reg_status', g.reg_status, 'reg_number', g.reg_number, 'reg_authority', g.reg_authority, 'reg_date', g.reg_date),
    'member', jsonb_build_object('id', m.id, 'member_no', m.member_no, 'member_code', m.member_code, 'full_name', m.full_name, 'joined_on', m.joined_on, 'nominee_name', m.nominee_name, 'nominee_relation', m.nominee_relation),
    'cycles', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'month_no', c.month_no, 'month', c.month, 'due_date', c.due_date, 'auction_date', c.auction_date, 'installment', c.installment,
        'dividend', public.chit_month_dividend(m.id, c.id), 'due', public.chit_month_due(m.id, c.id), 'paid', public.chit_month_paid(m.id, c.id),
        'selection', case when c.selection = 'planned' and g.rules ->> 'scheme_type' <> 'rotation' then 'none' else c.selection end,
        'chosen', case when c.selection <> 'none' then (select jsonb_build_object('name', w.full_name, 'member_no', w.member_no, 'mine', w.id = m.id) from public.chit_group_members w where w.id = c.member_id) end,
        'block', coalesce(case when exists (select 1 from public.chit_lifting_requests q where q.member_id = m.id and q.cycle_id = c.id and q.status <> 'withdrawn') then 'You already asked for this month.' end, public.chit_block(m.id, c.id, 'ask')),
        'result', (select jsonb_build_object('name', w.full_name, 'member_no', w.member_no, 'mine', w.id = m.id, 'result_date', r.result_date, 'method', r.method, 'discount', r.discount, 'dividend_each', r.dividend_each, 'net_payout', r.net_payout, 'corrected_at', r.corrected_at)
            || case when w.id = m.id then jsonb_build_object('commission', r.commission, 'payout_status', r.payout_status, 'payout_date', r.payout_date, 'payout_reference', r.payout_reference) else '{}' end
          from public.chit_lifting_results r join public.chit_group_members w on w.id = r.member_id where r.cycle_id = c.id and r.status = 'published')) order by c.month_no)
      from public.chit_group_cycles c where c.group_id = g.id), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'cycle_id', y.cycle_id, 'amount', y.amount, 'paid_on', y.paid_on, 'method', y.method, 'reference', y.reference, 'status', y.status, 'reversal_reason', y.reversal_reason, 'created_at', y.created_at) order by y.paid_on desc, y.created_at desc)
      from public.chit_group_payments y where y.member_id = m.id), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'cycle_id', q.cycle_id, 'alt_cycle_id', q.alt_cycle_id, 'reason', q.reason, 'remarks', q.remarks, 'status', q.status, 'admin_remarks', q.admin_remarks, 'created_at', q.created_at, 'decided_at', q.decided_at, 'final_result', q.final_result) order by q.created_at desc)
      from public.chit_lifting_requests q where q.member_id = m.id), '[]')
  ) order by (g.status <> 'active'), g.start_date desc), '[]')
  from public.customer_profiles p
  join public.chit_group_members m on m.customer_id = p.id and m.user_id = p.user_id
  join public.chit_groups g on g.id = m.group_id and g.status <> 'draft'
  where p.id = p_customer and 'chit' = any (p.roles);
$$;

-- The signed-in customer's membership of a group, only while their account is active.
create or replace function public.chit_my_member(p_group uuid)
returns public.chit_group_members language sql stable security definer set search_path = '' as $$
  select m.* from public.chit_group_members m join public.customer_profiles c on c.id = m.customer_id and c.user_id = m.user_id join public.chit_groups g on g.id = m.group_id
  where m.group_id = p_group and c.auth_user_id = auth.uid() and c.status = 'active' and 'chit' = any (c.roles) and g.status <> 'draft' limit 1;
$$;

create or replace function public.chit_request_submit(p_group uuid, p_cycle uuid, p_alt uuid, p_reason text, p_remarks text, p_accepted boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.chit_group_members; c public.chit_group_cycles; v text; v_id uuid;
begin
  if auth.uid() is null then perform public.portal_fail('PT403', 'Sign in to continue.'); end if;
  m := public.chit_my_member(p_group);
  -- The same answer for "does not exist" and "not yours".
  if m.id is null then perform public.portal_fail('PT404', 'That chit group was not found.'); end if;
  perform 1 from public.chit_groups where id = m.group_id for update;
  select * into c from public.chit_group_cycles where id = p_cycle and group_id = m.group_id;
  if c.id is null then perform public.portal_fail('PT404', 'That month was not found.'); end if;
  if not coalesce(p_accepted, false) then perform public.portal_fail('PT422', 'Accept the terms and conditions first.'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform public.portal_fail('PT422', 'Write the reason for your request.'); end if;
  if exists (select 1 from public.chit_lifting_requests where member_id = m.id and cycle_id = c.id and status <> 'withdrawn') then perform public.portal_fail('PT409', 'You already asked for this month.'); end if;
  v := public.chit_block(m.id, c.id, 'ask');
  if v is not null then perform public.portal_fail('PT409', v); end if;
  if p_alt is not null then
    if p_alt = c.id or not exists (select 1 from public.chit_group_cycles where id = p_alt and group_id = m.group_id) then perform public.portal_fail('PT422', 'Choose a different month as your second preference.'); end if;
    v := public.chit_block(m.id, p_alt, 'ask');
    if v is not null then perform public.portal_fail('PT409', 'Second preference: ' || v); end if;
  end if;
  insert into public.chit_lifting_requests (user_id, group_id, member_id, cycle_id, alt_cycle_id, reason, remarks, declaration, requested_by)
  values (m.user_id, m.group_id, m.id, c.id, p_alt, left(btrim(p_reason), 500), left(btrim(coalesce(p_remarks, '')), 500),
    'Submitting a lifting request does not guarantee chit allotment. The final decision will follow the applicable chit agreement and official scheme process.', auth.uid()) returning id into v_id;
  perform public.chit_log(m.group_id, 'request', v_id, 'submitted', m.full_name || ', month ' || c.month_no, null, 'submitted', null, null, 'customer');
  insert into public.notifications (user_id, channel, title, body, link) values (m.user_id, 'in_app', 'New lifting request', left(m.full_name || ' asked for ' || to_char(c.month, 'Mon YYYY') || '.', 300), '/chit-groups/requests');
  perform public.chit_tell(m.group_id, m.id, 'chit_request', 'chitrq:' || v_id || ':0', 'Lifting request submitted', 'You will be told when it is reviewed.', '/portal/chit-requests');
  return v_id;
end;
$$;

create or replace function public.chit_request_withdraw(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.chit_lifting_requests; m public.chit_group_members;
begin
  if auth.uid() is null then perform public.portal_fail('PT403', 'Sign in to continue.'); end if;
  select * into q from public.chit_lifting_requests where id = p_request for update;
  if q.id is not null then m := public.chit_my_member(q.group_id); end if;
  if m.id is null or m.id <> q.member_id then perform public.portal_fail('PT404', 'That request was not found.'); end if;
  if q.status not in ('submitted', 'under_review', 'waitlisted') then perform public.portal_fail('PT409', 'This request can no longer be withdrawn.'); end if;
  update public.chit_lifting_requests set status = 'withdrawn' where id = q.id;
  perform public.chit_log(q.group_id, 'request', q.id, 'withdrawn', m.full_name, q.status, 'withdrawn', null, null, 'customer');
  insert into public.notifications (user_id, channel, title, body, link) values (q.user_id, 'in_app', 'Lifting request withdrawn', left(m.full_name || ' withdrew a request.', 300), '/chit-groups/requests');
end;
$$;

-- ================================================================ joining the portal's own functions

create or replace function public.portal_owns_chit_payment(p_customer uuid, p_payment uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.customer_profiles c join public.chit_group_members m on m.customer_id = c.id and m.user_id = c.user_id join public.chit_group_payments y on y.member_id = m.id
    where c.id = p_customer and 'chit' = any (c.roles) and y.id = p_payment);
$$;

-- What a customer sees = rent and loans (the function of 0041, renamed) + chits + chit receipts.
do $$
begin
  if to_regprocedure('public.portal_customer_base_json(uuid)') is null then
    alter function public.portal_customer_json(uuid) rename to portal_customer_base_json;
  end if;
end $$;
create or replace function public.portal_customer_json(p_customer uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select b.j || jsonb_build_object(
    'prefs', (b.j -> 'prefs') || jsonb_build_object('chit', c.notify_chit),
    'chits', public.portal_chit_json(c.id),
    'receipts', (b.j -> 'receipts') || coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'payment_id', e.payment_id, 'receipt_no', e.receipt_no, 'status', e.status, 'status_reason', e.status_reason,
        'issued_at', e.issued_at, 'amount', e.snapshot #> '{payment,amount}', 'date', e.snapshot #> '{payment,date}') order by e.issued_at desc)
      from public.payment_receipts e where e.kind = 'chit' and e.user_id = c.user_id and public.portal_owns_chit_payment(c.id, e.payment_id)), '[]'))
  from public.customer_profiles c cross join lateral (select public.portal_customer_base_json(c.id) as j) b where c.id = p_customer;
$$;

create or replace function public.portal_chit_snapshot(p_payment uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'owner', public.portal_owner_contact(y.user_id),
    'party', jsonb_build_object('name', m.full_name, 'code', m.member_code, 'mobile', m.mobile),
    'group', jsonb_build_object('name', g.name, 'code', g.code, 'member_no', m.member_no, 'month_no', c.month_no, 'months', g.months, 'month', c.month, 'due_date', c.due_date),
    'payment', jsonb_build_object('amount', y.amount, 'date', y.paid_on, 'mode', y.method, 'reference', y.reference, 'remarks', case when s.show_payment_notes then y.notes else '' end),
    'installment', c.installment, 'dividend', public.chit_month_dividend(m.id, c.id), 'due', public.chit_month_due(m.id, c.id),
    'paid_before', b.amount, 'remaining', greatest(0, public.chit_month_due(m.id, c.id) - b.amount - y.amount))
  from public.chit_group_payments y join public.chit_group_members m on m.id = y.member_id join public.chit_groups g on g.id = y.group_id join public.chit_group_cycles c on c.id = y.cycle_id
  left join public.portal_settings s on s.user_id = y.user_id
  cross join lateral (select coalesce(sum(o.amount), 0)::bigint as amount from public.chit_group_payments o where o.member_id = y.member_id and o.cycle_id = y.cycle_id and o.status = 'active' and o.id <> y.id
    and (o.paid_on, o.created_at, o.id) < (y.paid_on, y.created_at, y.id)) b
  where y.id = p_payment;
$$;

drop function if exists public.portal_set_prefs(boolean, boolean, boolean);
create or replace function public.portal_set_prefs(p_rent boolean, p_loan boolean, p_payments boolean, p_chit boolean default null)
returns void language sql security definer set search_path = '' as $$
  update public.customer_profiles set notify_rent = p_rent, notify_loan = p_loan, notify_payments = p_payments, notify_chit = coalesce(p_chit, notify_chit)
  where auth_user_id = auth.uid() and status = 'active';
$$;

-- portal_notice, portal_receipt and customer_save of 0041, each with the chit role added.
create or replace function public.portal_notice(p_customer uuid, p_kind text, p_key text, p_title text, p_body text, p_link text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare c public.customer_profiles; v_id uuid; v_note uuid;
begin
  select * into c from public.customer_profiles where id = p_customer and status = 'active';
  if c.id is null then return false; end if;
  if (p_kind like 'rent\_%' and not c.notify_rent) or (p_kind like 'loan\_%' and not c.notify_loan) or (p_kind like 'payment\_%' and not c.notify_payments)
     or (p_kind in ('chit_upcoming', 'chit_due', 'chit_overdue', 'chit_lifting') and not c.notify_chit) then return false; end if;
  insert into public.customer_notices (user_id, customer_id, kind, dedupe_key, title, body)
  values (c.user_id, c.id, p_kind, p_key, p_title, p_body) on conflict (dedupe_key) do nothing returning id into v_id;
  if v_id is null then return false; end if;
  insert into public.notifications (user_id, channel, title, body, link) values (c.auth_user_id, 'in_app', p_title, p_body, p_link) returning id into v_note;
  update public.customer_notices set notification_id = v_note where id = v_id;
  return true;
end;
$$;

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
  elsif p_kind = 'chit' then
    select user_id, status = 'active' into v_owner, v_ok from public.chit_group_payments where id = p_payment;
  end if;
  -- The same answer for "does not exist" and "not yours".
  if v_owner is null or not (v_owner = auth.uid() or exists (
      select 1 from public.customer_profiles c where c.auth_user_id = auth.uid() and c.status = 'active' and c.user_id = v_owner and (
        (p_kind = 'rent' and public.portal_owns_rent_payment(c.id, p_payment))
        or (p_kind = 'chit' and public.portal_owns_chit_payment(c.id, p_payment))
        or (p_kind = 'loan' and 'borrower' = any (c.roles) and exists (select 1 from public.lending_payments y join public.customer_loans k on k.record_id = y.record_id where y.id = p_payment and k.customer_id = c.id))))) then
    perform public.portal_fail('PT404', 'That payment was not found.');
  end if;
  if not v_ok then perform public.portal_fail('PT409', case when p_kind = 'chit' then 'This payment was reversed, so it has no valid receipt.' else 'A receipt is available once the payment is verified.' end); end if;

  perform pg_advisory_xact_lock(hashtextextended('receipt:' || p_payment::text, 0));
  v_snap := case p_kind when 'rent' then public.portal_rent_snapshot(p_payment) when 'chit' then public.portal_chit_snapshot(p_payment) else public.portal_loan_snapshot(p_payment) end;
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
  -- A login linked to a chit group stays a chit member, whatever the form (or an older app) says.
  if v_id is not null and exists (select 1 from public.chit_group_members where customer_id = v_id and user_id = auth.uid()) then v_roles := array(select distinct unnest(v_roles || array['chit']) order by 1); end if;
  if cardinality(v_roles) = 0 or not v_roles <@ array['tenant', 'borrower', 'chit'] then perform public.portal_fail('PT422', 'Choose tenant, borrower or chit member.'); end if;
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

-- ================================================================ documents (admin only, private bucket)

alter table public.finance_attachments drop constraint if exists finance_attachments_entity_type_check;
alter table public.finance_attachments add constraint finance_attachments_entity_type_check check (entity_type in (
  'transaction', 'chit_fund', 'chit_installment', 'lending_record', 'lending_payment', 'interest_entry', 'calendar_event', 'bill', 'bill_payment', 'chit_group', 'chit_result'));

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
          when 'chit_group' then exists (select 1 from public.chit_groups x where x.id = new.entity_id and x.user_id = new.user_id)
          when 'chit_result' then exists (select 1 from public.chit_lifting_results x where x.id = new.entity_id and x.user_id = new.user_id)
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
drop trigger if exists chit_groups_attachments_cleanup on public.chit_groups;
create trigger chit_groups_attachments_cleanup after delete on public.chit_groups for each row execute function public.finance_attachments_cleanup('chit_group');

-- ================================================================ who may call what

do $$
declare f text;
begin
  -- Internal.
  foreach f in array array['chit_today()',
    'chit_rules_clean(jsonb)',
    'chit_calc(bigint, int, bigint, jsonb, bigint, bigint)',
    'chit_month_dividend(uuid, uuid)',
    'chit_month_due(uuid, uuid)',
    'chit_month_paid(uuid, uuid)',
    'chit_block(uuid, uuid, text)',
    'chit_log(uuid, text, uuid, text, text, text, text, jsonb, jsonb, text)',
    'chit_own(uuid)',
    'chit_tell(uuid, uuid, text, text, text, text, text)',
    'chit_activation_blocks(public.chit_groups)',
    'chit_my_member(uuid)',
    'portal_chit_json(uuid)',
    'portal_customer_json(uuid)',
    'portal_customer_base_json(uuid)',
    'portal_owns_chit_payment(uuid, uuid)',
    'portal_chit_snapshot(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- Signed-in users. Owner functions check portal_assert_owner() and the row's owner; the last three
  -- work only on the caller's own membership, requests and settings.
  foreach f in array array['chit_group_save(jsonb)',
    'chit_group_set_status(uuid, text, text, boolean)',
    'chit_group_delete(uuid)',
    'chit_member_save(jsonb)',
    'chit_members_import(uuid, jsonb)',
    'chit_member_remove(uuid)',
    'chit_member_login(uuid, text, uuid)',
    'chit_member_unlink(uuid)',
    'chit_payment_save(jsonb)',
    'chit_payment_reverse(uuid, text)',
    'chit_cycle_save(uuid, date, date, text, uuid)',
    'chit_request_decide(uuid, text, text)',
    'chit_result_save(jsonb)',
    'chit_result_publish(uuid)',
    'chit_payout_save(uuid, text, date, text, text)',
    'chit_owner_data()',
    'chit_group_history(uuid)',
    'chit_request_submit(uuid, uuid, uuid, text, text, boolean)',
    'chit_request_withdraw(uuid)',
    'portal_set_prefs(boolean, boolean, boolean, boolean)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
