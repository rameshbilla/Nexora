-- Nexora · 0010 · Trip Expenses & Group Settlement
--
-- Shared data: unlike every earlier table, trip rows are visible to all ACTIVE members of the
-- trip, not just one owner. Access is decided by trip_role() / is_trip_member().
--
-- Money: bigint minor units (paise for INR). `*_base` columns are in the trip's base currency.
-- Splits are rounded once by the app's deterministic engine and re-checked here exactly;
-- balances are plain sums of stored integers (trip_balances), so they always total zero.
--
-- Writes to expenses, payers, splits, settlements and members go only through the
-- SECURITY DEFINER functions below (one transaction each, idempotent, permission-checked).
-- Clients have no direct write policies on those tables.

-- ---------------------------------------------------------------------------------------
-- Tables

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  destination text not null default '' check (char_length(destination) <= 120),
  description text not null default '' check (char_length(description) <= 1000),
  start_date date not null,
  end_date date not null,
  cover_path text,
  base_currency text not null default 'INR' check (base_currency ~ '^[A-Z]{3}$'),
  budget bigint check (budget is null or budget >= 0),
  status text not null default 'upcoming' check (status in ('upcoming', 'ongoing', 'completed', 'archived')),
  created_by uuid not null default auth.uid() references public.profiles (id),
  updated_by uuid references public.profiles (id),
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (end_date >= start_date)
);

create table public.trip_members (
  id uuid primary key default gen_random_uuid(), -- the trip membership ID
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  display_name text not null check (char_length(display_name) between 1 and 60),
  phone text check (phone is null or char_length(phone) <= 20),
  email text check (email is null or char_length(email) <= 200),
  avatar_path text,
  role text not null default 'member' check (role in ('admin', 'member', 'guest')),
  status text not null default 'active' check (status in ('invited', 'active', 'removed')),
  sort_order int not null default 0,
  joined_at timestamptz,
  removed_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trip_id, user_id)
);
create index trip_members_user on public.trip_members (user_id) where user_id is not null;
create index trip_members_trip on public.trip_members (trip_id, sort_order);

create table public.trip_invitations (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete cascade,
  email text,
  phone text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired')),
  expires_at timestamptz not null default now() + interval '30 days',
  invited_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email is not null or phone is not null)
);
create index trip_invitations_email on public.trip_invitations (lower(email)) where status = 'pending';

create table public.trip_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  category text not null default 'other' check (category in ('accommodation', 'food', 'transport', 'travel_tickets', 'fuel', 'shopping', 'activities', 'tickets', 'groceries', 'medical', 'other')),
  notes text not null default '' check (char_length(notes) <= 1000),
  spent_at timestamptz not null,
  location text check (location is null or char_length(location) <= 120),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount bigint not null check (amount > 0),
  fx_rate numeric(24, 10) not null default 1 check (fx_rate > 0),
  fx_at timestamptz,
  amount_base bigint not null check (amount_base > 0),
  split_method text not null check (split_method in ('equal', 'exact', 'percent', 'shares')),
  reference text check (reference is null or char_length(reference) <= 100),
  idempotency_key uuid not null,
  version int not null default 1,
  created_by uuid not null references public.profiles (id),
  updated_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index trip_expenses_trip_time on public.trip_expenses (trip_id, spent_at desc);

create table public.trip_expense_payers (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.trip_expenses (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete restrict,
  amount bigint not null check (amount > 0),
  amount_base bigint not null check (amount_base >= 0),
  status text not null default 'paid' check (status in ('paid', 'pending')),
  paid_at timestamptz,
  method text not null default 'upi' check (method in ('cash', 'upi', 'card', 'bank_transfer', 'other')),
  reference text check (reference is null or char_length(reference) <= 100),
  unique (expense_id, member_id),
  check (status = 'pending' or paid_at is not null)
);
create index trip_expense_payers_member on public.trip_expense_payers (member_id);

create table public.trip_expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.trip_expenses (id) on delete cascade,
  member_id uuid not null references public.trip_members (id) on delete restrict,
  input bigint check (input is null or input >= 0),
  share_base bigint not null check (share_base >= 0),
  unique (expense_id, member_id)
);
create index trip_expense_splits_member on public.trip_expense_splits (member_id);

create table public.trip_settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  from_member_id uuid not null references public.trip_members (id) on delete restrict,
  to_member_id uuid not null references public.trip_members (id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount bigint not null check (amount > 0),
  fx_rate numeric(24, 10) not null default 1 check (fx_rate > 0),
  amount_base bigint not null check (amount_base > 0),
  method text not null default 'upi' check (method in ('cash', 'upi', 'card', 'bank_transfer', 'other')),
  paid_at timestamptz not null,
  reference text check (reference is null or char_length(reference) <= 100),
  proof_path text,
  status text not null default 'pending' check (status in ('pending', 'completed', 'disputed', 'cancelled')),
  note text not null default '' check (char_length(note) <= 500),
  reverses_id uuid references public.trip_settlements (id),
  idempotency_key uuid not null unique,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (from_member_id <> to_member_id)
);
create index trip_settlements_trip on public.trip_settlements (trip_id, paid_at desc);

create table public.trip_settlement_events (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references public.trip_settlements (id) on delete cascade,
  from_status text,
  to_status text not null,
  note text not null default '',
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index trip_settlement_events_s on public.trip_settlement_events (settlement_id, created_at);

create table public.trip_receipts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  expense_id uuid references public.trip_expenses (id) on delete cascade,
  settlement_id uuid references public.trip_settlements (id) on delete cascade,
  storage_path text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes int not null check (size_bytes between 1 and 10485760),
  sha256 text not null,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index trip_receipts_expense on public.trip_receipts (expense_id);

create table public.trip_activity_logs (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  actor_name text not null default '',
  action text not null,
  entity_type text not null check (entity_type in ('trip', 'member', 'expense', 'settlement', 'budget')),
  entity_id uuid,
  summary text not null default '',
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index trip_activity_trip_time on public.trip_activity_logs (trip_id, created_at desc);
create index trip_activity_entity on public.trip_activity_logs (entity_id);

create table public.trip_budgets (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  category text check (category is null or category in ('accommodation', 'food', 'transport', 'travel_tickets', 'fuel', 'shopping', 'activities', 'tickets', 'groceries', 'medical', 'other')),
  amount bigint not null check (amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index trip_budgets_one_per_category on public.trip_budgets (trip_id, coalesce(category, '*'));

-- Server-only: every idempotency key a write function has already applied.
create table public.trip_idempotency (
  key uuid primary key,
  user_id uuid not null,
  operation text not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['trips', 'trip_members', 'trip_invitations', 'trip_expenses', 'trip_settlements', 'trip_receipts', 'trip_budgets'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------
-- Access helpers

create or replace function public.trip_role(p_trip uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.trip_members m
  where m.trip_id = p_trip and m.user_id = (select auth.uid()) and m.status = 'active'
  limit 1;
$$;

create or replace function public.is_trip_member(p_trip uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trip_members m where m.trip_id = p_trip and m.user_id = (select auth.uid()) and m.status = 'active');
$$;

-- Storage helper: is the first folder of an object path a trip the caller belongs to?
create or replace function public.trip_folder_member(p_name text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare f text := (storage.foldername(p_name))[1];
begin
  if f is null or f !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public.is_trip_member(f::uuid);
end;
$$;

-- Minor-unit digits per currency (mirrors src/app/shared/domain/trip/money.ts).
create or replace function public.trip_minor_digits(p_code text)
returns int
language sql immutable set search_path = '' as $$
  select case upper(p_code) when 'JPY' then 0 when 'KRW' then 0 when 'VND' then 0 when 'IDR' then 0 when 'CLP' then 0 when 'ISK' then 0
    when 'BHD' then 3 when 'KWD' then 3 when 'OMR' then 3 when 'JOD' then 3 when 'TND' then 3 else 2 end;
$$;

-- Exact conversion with half-to-even rounding (mirrors convert() in money.ts).
create or replace function public.trip_convert(p_amount bigint, p_rate numeric, p_from text, p_to text)
returns bigint
language plpgsql immutable set search_path = '' as $$
declare
  x numeric;
  q numeric;
  r numeric;
begin
  if upper(p_from) = upper(p_to) then return p_amount; end if;
  x := p_amount::numeric * p_rate * (10::numeric ^ public.trip_minor_digits(p_to)) / (10::numeric ^ public.trip_minor_digits(p_from));
  q := floor(x);
  r := x - q;
  if r > 0.5 or (r = 0.5 and mod(q, 2) = 1) then q := q + 1; end if;
  return q::bigint;
end;
$$;

-- Raise a user-safe error. Codes: PT403 forbidden, PT404 not found, PT409 conflict, PT422 invalid.
create or replace function public.trip_fail(p_code text, p_message text)
returns void
language plpgsql as $$
begin
  raise exception '%', p_message using errcode = p_code;
end;
$$;

create or replace function public.trip_actor_name(p_trip uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.display_name from public.trip_members m where m.trip_id = p_trip and m.user_id = (select auth.uid()) limit 1),
    (select nullif(p.full_name, '') from public.profiles p where p.id = (select auth.uid())),
    'Someone');
$$;

create or replace function public.trip_log(p_trip uuid, p_action text, p_entity text, p_entity_id uuid, p_summary text, p_before jsonb, p_after jsonb)
returns void
language sql security definer set search_path = '' as $$
  insert into public.trip_activity_logs (trip_id, actor_id, actor_name, action, entity_type, entity_id, summary, before, after)
  values (p_trip, (select auth.uid()), public.trip_actor_name(p_trip), p_action, p_entity, p_entity_id, p_summary, p_before, p_after);
$$;

-- In-app notification to every registered active member except the actor.
create or replace function public.trip_notify(p_trip uuid, p_title text, p_body text, p_link text, p_only_user uuid default null)
returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, channel, title, body, link)
  select m.user_id, 'in_app', p_title, p_body, p_link
  from public.trip_members m
  where m.trip_id = p_trip and m.status = 'active' and m.user_id is not null
    and m.user_id is distinct from (select auth.uid())
    and (p_only_user is null or m.user_id = p_only_user);
$$;

create or replace function public.trip_assert_writable(p_trip uuid, p_min_role text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  r text := public.trip_role(p_trip);
  st text;
begin
  if (select auth.uid()) is null then perform public.trip_fail('PT403', 'Please sign in again.'); end if;
  select t.status into st from public.trips t where t.id = p_trip and t.deleted_at is null;
  if st is null then perform public.trip_fail('PT404', 'This trip no longer exists.'); end if;
  if r is null then perform public.trip_fail('PT403', 'You are not a member of this trip.'); end if;
  if p_min_role = 'admin' and r <> 'admin' then perform public.trip_fail('PT403', 'Only a trip admin can do this.'); end if;
  if p_min_role = 'member' and r = 'guest' then perform public.trip_fail('PT403', 'Guests cannot change trip records.'); end if;
  if st = 'archived' then perform public.trip_fail('PT409', 'This trip is archived. Restore it to make changes.'); end if;
  return r;
end;
$$;

-- Returns the stored result if this idempotency key was already applied, else records it.
create or replace function public.trip_idem_seen(p_key uuid)
returns jsonb
language sql security definer set search_path = '' as $$
  select i.result from public.trip_idempotency i where i.key = p_key;
$$;

create or replace function public.trip_idem_store(p_key uuid, p_op text, p_result jsonb)
returns jsonb
language sql security definer set search_path = '' as $$
  insert into public.trip_idempotency (key, user_id, operation, result) values (p_key, (select auth.uid()), p_op, p_result)
  on conflict (key) do nothing;
  select p_result;
$$;

-- ---------------------------------------------------------------------------------------
-- Trips: direct insert/update by the client (RLS), creator becomes admin automatically.

create or replace function public.trips_after_insert()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.trip_members (trip_id, user_id, display_name, email, role, status, sort_order, joined_at, created_by)
  select new.id, new.created_by, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1), 'Me'), nullif(p.email, ''), 'admin', 'active', 0, now(), new.created_by
  from public.profiles p where p.id = new.created_by;
  perform public.trip_log(new.id, 'trip_created', 'trip', new.id, new.name, null, to_jsonb(new));
  return new;
end;
$$;
create trigger trips_after_insert after insert on public.trips for each row execute function public.trips_after_insert();

create or replace function public.trips_before_update()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by <> old.created_by or new.id <> old.id then perform public.trip_fail('PT422', 'Trip owner cannot be changed.'); end if;
  -- Archived trips are read-only except for restoring or deleting them.
  if old.status = 'archived' and new.status = 'archived' and new.deleted_at is not distinct from old.deleted_at then
    perform public.trip_fail('PT409', 'This trip is archived. Restore it to make changes.');
  end if;
  -- Converted amounts were recorded in the base currency, so it cannot change once expenses exist.
  if new.base_currency <> old.base_currency and exists (select 1 from public.trip_expenses e where e.trip_id = old.id) then
    perform public.trip_fail('PT409', 'The trip currency cannot change after expenses are added.');
  end if;
  new.version := old.version + 1;
  new.updated_by := (select auth.uid());
  return new;
end;
$$;
create trigger trips_before_update before update on public.trips for each row execute function public.trips_before_update();

create or replace function public.trips_after_update()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.trip_log(new.id,
    case when new.deleted_at is not null and old.deleted_at is null then 'trip_deleted'
         when new.status = 'archived' and old.status <> 'archived' then 'trip_archived'
         when old.status = 'archived' and new.status <> 'archived' then 'trip_restored'
         else 'trip_updated' end,
    'trip', new.id, new.name, to_jsonb(old), to_jsonb(new));
  return new;
end;
$$;
create trigger trips_after_update after update on public.trips for each row execute function public.trips_after_update();

-- ---------------------------------------------------------------------------------------
-- Members

create or replace function public.trip_save_member(p jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_trip uuid := (p ->> 'trip_id')::uuid;
  v_id uuid := (p ->> 'id')::uuid;
  v_name text := btrim(coalesce(p ->> 'display_name', ''));
  v_email text := nullif(lower(btrim(coalesce(p ->> 'email', ''))), '');
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
  v_role text := coalesce(p ->> 'role', 'member');
  v_invite boolean := coalesce((p ->> 'invite')::boolean, false);
  v_old public.trip_members;
  v_new public.trip_members;
begin
  perform public.trip_assert_writable(v_trip, 'admin');
  if v_name = '' then perform public.trip_fail('PT422', 'Enter a name.'); end if;
  if v_role not in ('admin', 'member', 'guest') then perform public.trip_fail('PT422', 'Choose a valid role.'); end if;
  if v_invite and v_email is null then perform public.trip_fail('PT422', 'An email address is needed to invite someone.'); end if;

  if v_id is not null then
    select * into v_old from public.trip_members where id = v_id and trip_id = v_trip;
    if not found then perform public.trip_fail('PT404', 'Member not found.'); end if;
    if v_old.role = 'admin' and v_role <> 'admin'
       and (select count(*) from public.trip_members where trip_id = v_trip and role = 'admin' and status = 'active') = 1 then
      perform public.trip_fail('PT409', 'A trip needs at least one admin.');
    end if;
    update public.trip_members set display_name = v_name, email = coalesce(v_email, email), phone = v_phone, role = v_role,
      avatar_path = coalesce(p ->> 'avatar_path', avatar_path)
    where id = v_id returning * into v_new;
    perform public.trip_log(v_trip, 'member_updated', 'member', v_id, v_name, to_jsonb(v_old), to_jsonb(v_new));
  else
    insert into public.trip_members (trip_id, display_name, email, phone, role, status, sort_order, joined_at, avatar_path)
    values (v_trip, v_name, v_email, v_phone, case when v_invite then v_role else case when v_role = 'admin' then 'member' else v_role end end,
            case when v_invite then 'invited' else 'active' end,
            coalesce((select max(sort_order) + 1 from public.trip_members where trip_id = v_trip), 0),
            case when v_invite then null else now() end, p ->> 'avatar_path')
    returning * into v_new;
    if v_invite then
      insert into public.trip_invitations (trip_id, member_id, email, phone) values (v_trip, v_new.id, v_email, v_phone);
      -- Notify the invitee if they already use Nexora (matched by exact email, never revealed to the inviter).
      insert into public.notifications (user_id, channel, title, body, link)
      select p2.id, 'in_app', 'Trip invitation', public.trip_actor_name(v_trip) || ' invited you to ' || (select name from public.trips where id = v_trip), '/trips'
      from public.profiles p2 where lower(p2.email) = v_email and p2.id <> (select auth.uid());
    end if;
    perform public.trip_log(v_trip, case when v_invite then 'member_invited' else 'member_added' end, 'member', v_new.id, v_name, null, to_jsonb(v_new));
  end if;
  return to_jsonb(v_new);
end;
$$;

-- Removes a member. With any financial history the member is only marked removed.
create or replace function public.trip_remove_member(p_member uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.trip_members;
  has_history boolean;
begin
  select * into m from public.trip_members where id = p_member;
  if not found then perform public.trip_fail('PT404', 'Member not found.'); end if;
  -- Members may leave a trip themselves; otherwise only admins remove people.
  if m.user_id is distinct from (select auth.uid()) then perform public.trip_assert_writable(m.trip_id, 'admin');
  else perform public.trip_assert_writable(m.trip_id, 'guest'); end if;
  if m.role = 'admin' and (select count(*) from public.trip_members where trip_id = m.trip_id and role = 'admin' and status = 'active') = 1 then
    perform public.trip_fail('PT409', 'Make someone else an admin before removing the only admin.');
  end if;
  has_history := exists (select 1 from public.trip_expense_payers x join public.trip_expenses e on e.id = x.expense_id where x.member_id = p_member)
              or exists (select 1 from public.trip_expense_splits x where x.member_id = p_member)
              or exists (select 1 from public.trip_settlements s where s.from_member_id = p_member or s.to_member_id = p_member);
  perform public.trip_log(m.trip_id, 'member_removed', 'member', m.id, m.display_name, to_jsonb(m), null);
  if has_history then
    update public.trip_members set status = 'removed', removed_at = now() where id = p_member;
    update public.trip_invitations set status = 'expired' where member_id = p_member and status = 'pending';
    return jsonb_build_object('id', p_member, 'removed', 'soft');
  end if;
  delete from public.trip_members where id = p_member;
  return jsonb_build_object('id', p_member, 'removed', 'deleted');
end;
$$;

-- Pending invitations addressed to the signed-in user's email.
create or replace function public.trip_my_invitations()
returns table (invitation_id uuid, trip_id uuid, trip_name text, destination text, start_date date, end_date date, invited_by_name text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, t.id, t.name, t.destination, t.start_date, t.end_date,
         coalesce((select m.display_name from public.trip_members m where m.trip_id = t.id and m.user_id = i.invited_by limit 1), 'A friend'),
         i.created_at
  from public.trip_invitations i
  join public.trips t on t.id = i.trip_id and t.deleted_at is null
  where i.status = 'pending' and i.expires_at > now()
    and lower(i.email) = lower((select email from auth.users where id = (select auth.uid())));
$$;

create or replace function public.trip_respond_invitation(p_invitation uuid, p_accept boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  inv public.trip_invitations;
  my_email text := (select lower(email) from auth.users where id = (select auth.uid()));
begin
  select * into inv from public.trip_invitations where id = p_invitation for update;
  if not found or inv.status <> 'pending' or inv.expires_at <= now() or lower(inv.email) is distinct from my_email then
    perform public.trip_fail('PT404', 'This invitation is no longer available.');
  end if;
  if not p_accept then
    update public.trip_invitations set status = 'declined' where id = inv.id;
    return jsonb_build_object('trip_id', inv.trip_id, 'accepted', false);
  end if;
  if exists (select 1 from public.trip_members where trip_id = inv.trip_id and user_id = (select auth.uid())) then
    perform public.trip_fail('PT409', 'You are already a member of this trip.');
  end if;
  update public.trip_members set user_id = (select auth.uid()), status = 'active', joined_at = now() where id = inv.member_id;
  update public.trip_invitations set status = 'accepted' where id = inv.id;
  perform public.trip_log(inv.trip_id, 'member_joined', 'member', inv.member_id, '', null, null);
  perform public.trip_notify(inv.trip_id, 'New trip member', public.trip_actor_name(inv.trip_id) || ' joined the trip', '/trips/' || inv.trip_id);
  return jsonb_build_object('trip_id', inv.trip_id, 'accepted', true);
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Expenses

create or replace function public.trip_save_expense(p jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_trip uuid := (p ->> 'trip_id')::uuid;
  v_id uuid := coalesce((p ->> 'id')::uuid, gen_random_uuid());
  v_key uuid := (p ->> 'idempotency_key')::uuid;
  v_base_version int := (p ->> 'base_version')::int;
  v_role text;
  v_prev jsonb;
  v_old public.trip_expenses;
  v_new public.trip_expenses;
  v_cur text;
  v_payers jsonb := coalesce(p -> 'payers', '[]'::jsonb);
  v_splits jsonb := coalesce(p -> 'splits', '[]'::jsonb);
  v_result jsonb;
  v_snapshot jsonb;
begin
  if v_key is null then perform public.trip_fail('PT422', 'Missing request key.'); end if;
  v_prev := public.trip_idem_seen(v_key);
  if v_prev is not null then return v_prev || jsonb_build_object('replayed', true); end if;

  v_role := public.trip_assert_writable(v_trip, 'member');
  select base_currency into v_cur from public.trips where id = v_trip;
  if upper(p ->> 'currency') = v_cur and (p ->> 'fx_rate')::numeric <> 1 then perform public.trip_fail('PT422', 'Exchange rate must be 1 for the trip currency.'); end if;
  if jsonb_array_length(v_payers) = 0 then perform public.trip_fail('PT422', 'Choose who paid.'); end if;
  if jsonb_array_length(v_splits) = 0 then perform public.trip_fail('PT422', 'Choose at least one person to share this expense.'); end if;

  select * into v_old from public.trip_expenses where id = v_id for update;
  if found then
    if v_old.trip_id <> v_trip then perform public.trip_fail('PT422', 'Expense belongs to another trip.'); end if;
    if v_base_version is null then
      -- A create that was already applied (retried with a new key): return it unchanged.
      return jsonb_build_object('id', v_old.id, 'version', v_old.version, 'replayed', true);
    end if;
    if v_old.deleted_at is not null then perform public.trip_fail('PT409', 'This expense was deleted by someone else.'); end if;
    if v_old.created_by <> (select auth.uid()) and v_role <> 'admin' then perform public.trip_fail('PT403', 'Only the person who added this expense or a trip admin can edit it.'); end if;
    if v_old.version <> v_base_version then perform public.trip_fail('PT409', 'Someone else changed this expense. Reload it and try again.'); end if;
    v_snapshot := to_jsonb(v_old) || jsonb_build_object(
      'payers', (select coalesce(jsonb_agg(to_jsonb(x) - 'id' - 'expense_id'), '[]') from public.trip_expense_payers x where x.expense_id = v_id),
      'splits', (select coalesce(jsonb_agg(to_jsonb(x) - 'id' - 'expense_id'), '[]') from public.trip_expense_splits x where x.expense_id = v_id));
    update public.trip_expenses set
      title = p ->> 'title', category = p ->> 'category', notes = coalesce(p ->> 'notes', ''), spent_at = (p ->> 'spent_at')::timestamptz,
      location = nullif(p ->> 'location', ''), currency = upper(p ->> 'currency'), amount = (p ->> 'amount')::bigint,
      fx_rate = (p ->> 'fx_rate')::numeric, fx_at = case when (p ->> 'fx_rate')::numeric = v_old.fx_rate then v_old.fx_at else now() end,
      amount_base = (p ->> 'amount_base')::bigint, split_method = p ->> 'split_method', reference = nullif(p ->> 'reference', ''),
      idempotency_key = v_key, version = version + 1, updated_by = (select auth.uid())
    where id = v_id returning * into v_new;
    delete from public.trip_expense_payers where expense_id = v_id;
    delete from public.trip_expense_splits where expense_id = v_id;
  else
    insert into public.trip_expenses (id, trip_id, title, category, notes, spent_at, location, currency, amount, fx_rate, fx_at, amount_base, split_method, reference, idempotency_key, created_by)
    values (v_id, v_trip, p ->> 'title', p ->> 'category', coalesce(p ->> 'notes', ''), (p ->> 'spent_at')::timestamptz, nullif(p ->> 'location', ''),
            upper(p ->> 'currency'), (p ->> 'amount')::bigint, (p ->> 'fx_rate')::numeric,
            case when upper(p ->> 'currency') = v_cur then null else now() end,
            (p ->> 'amount_base')::bigint, p ->> 'split_method', nullif(p ->> 'reference', ''), v_key, (select auth.uid()))
    returning * into v_new;
  end if;

  insert into public.trip_expense_payers (expense_id, member_id, amount, amount_base, status, paid_at, method, reference)
  select v_id, x.member_id, x.amount, x.amount_base, coalesce(x.status, 'paid'), x.paid_at, coalesce(x.method, 'upi'), nullif(x.reference, '')
  from jsonb_to_recordset(v_payers) as x(member_id uuid, amount bigint, amount_base bigint, status text, paid_at timestamptz, method text, reference text);

  insert into public.trip_expense_splits (expense_id, member_id, input, share_base)
  select v_id, x.member_id, x.input, x.share_base
  from jsonb_to_recordset(v_splits) as x(member_id uuid, input bigint, share_base bigint);

  -- Everyone involved must be a member of this trip and not removed.
  if exists (
    select 1 from (select member_id from public.trip_expense_payers where expense_id = v_id union all select member_id from public.trip_expense_splits where expense_id = v_id) x
    left join public.trip_members m on m.id = x.member_id and m.trip_id = v_trip and m.status <> 'removed'
    where m.id is null
  ) then perform public.trip_fail('PT422', 'Everyone in an expense must be a current trip member.'); end if;

  -- The converted amount must match the stored rate exactly (the server re-does the maths).
  if v_new.amount_base <> public.trip_convert(v_new.amount, v_new.fx_rate, v_new.currency, v_cur) then
    perform public.trip_fail('PT422', 'The converted amount does not match the exchange rate.');
  end if;
  -- Exact integer checks: payers and shares each add up to the expense.
  if (select sum(amount) from public.trip_expense_payers where expense_id = v_id) <> v_new.amount then perform public.trip_fail('PT422', 'Payments must add up to the expense amount.'); end if;
  if (select sum(amount_base) from public.trip_expense_payers where expense_id = v_id) <> v_new.amount_base then perform public.trip_fail('PT422', 'Converted payments must add up to the converted amount.'); end if;
  if (select sum(share_base) from public.trip_expense_splits where expense_id = v_id) <> v_new.amount_base then perform public.trip_fail('PT422', 'Shares must add up to the expense amount.'); end if;

  v_result := jsonb_build_object('id', v_new.id, 'version', v_new.version);
  perform public.trip_log(v_trip, case when v_old.id is null then 'expense_added' else 'expense_updated' end, 'expense', v_id, v_new.title,
    v_snapshot,
    to_jsonb(v_new) || jsonb_build_object('payers', v_payers, 'splits', v_splits));
  perform public.trip_notify(v_trip,
    case when v_old.id is null then 'New trip expense' else 'Trip expense updated' end,
    public.trip_actor_name(v_trip) || case when v_old.id is null then ' added ' else ' updated ' end || v_new.title,
    '/trips/' || v_trip || '/expenses/' || v_id);
  return public.trip_idem_store(v_key, 'save_expense', v_result);
end;
$$;

create or replace function public.trip_delete_expense(p_id uuid, p_base_version int, p_key uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.trip_expenses;
  v_role text;
  v_prev jsonb := public.trip_idem_seen(p_key);
begin
  if v_prev is not null then return v_prev || jsonb_build_object('replayed', true); end if;
  select * into e from public.trip_expenses where id = p_id for update;
  if not found then perform public.trip_fail('PT404', 'Expense not found.'); end if;
  v_role := public.trip_assert_writable(e.trip_id, 'member');
  if e.deleted_at is not null then return jsonb_build_object('id', p_id, 'version', e.version, 'replayed', true); end if;
  if e.created_by <> (select auth.uid()) and v_role <> 'admin' then perform public.trip_fail('PT403', 'Only the person who added this expense or a trip admin can delete it.'); end if;
  if p_base_version is not null and e.version <> p_base_version then perform public.trip_fail('PT409', 'Someone else changed this expense. Reload it and try again.'); end if;
  update public.trip_expenses set deleted_at = now(), version = version + 1, updated_by = (select auth.uid()) where id = p_id;
  perform public.trip_log(e.trip_id, 'expense_deleted', 'expense', p_id, e.title, to_jsonb(e), null);
  perform public.trip_notify(e.trip_id, 'Trip expense deleted', public.trip_actor_name(e.trip_id) || ' deleted ' || e.title, '/trips/' || e.trip_id);
  return public.trip_idem_store(p_key, 'delete_expense', jsonb_build_object('id', p_id, 'version', e.version + 1));
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Settlements
--
-- A reimbursement is recorded as `pending`. It becomes `completed` (and only then counts in
-- balances) when the receiver confirms it, or a trip admin confirms it for a guest receiver.
-- If the receiver records it themselves, it is completed immediately.

create or replace function public.trip_can_confirm(p_trip uuid, p_to_member uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trip_members m where m.id = p_to_member and m.user_id = (select auth.uid()))
      or (public.trip_role(p_trip) = 'admin' and exists (select 1 from public.trip_members m where m.id = p_to_member and m.user_id is null));
$$;

create or replace function public.trip_record_settlement(p jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_trip uuid := (p ->> 'trip_id')::uuid;
  v_key uuid := (p ->> 'idempotency_key')::uuid;
  v_prev jsonb;
  v_from uuid := (p ->> 'from_member_id')::uuid;
  v_to uuid := (p ->> 'to_member_id')::uuid;
  v_status text;
  v_cur text;
  s public.trip_settlements;
begin
  if v_key is null then perform public.trip_fail('PT422', 'Missing request key.'); end if;
  v_prev := public.trip_idem_seen(v_key);
  if v_prev is not null then return v_prev || jsonb_build_object('replayed', true); end if;
  perform public.trip_assert_writable(v_trip, 'member');
  if v_from = v_to then perform public.trip_fail('PT422', 'Payer and receiver must be different people.'); end if;
  if (select count(*) from public.trip_members where id in (v_from, v_to) and trip_id = v_trip) <> 2 then perform public.trip_fail('PT422', 'Both people must be trip members.'); end if;
  if coalesce((p ->> 'amount_base')::bigint, 0) <= 0 then perform public.trip_fail('PT422', 'Enter an amount greater than zero.'); end if;
  select base_currency into v_cur from public.trips where id = v_trip;
  v_status := case when coalesce(p ->> 'status', 'completed') = 'completed' and public.trip_can_confirm(v_trip, v_to) then 'completed' else 'pending' end;

  insert into public.trip_settlements (trip_id, from_member_id, to_member_id, currency, amount, fx_rate, amount_base, method, paid_at, reference, proof_path, status, note, reverses_id, idempotency_key, created_by)
  values (v_trip, v_from, v_to, upper(coalesce(p ->> 'currency', v_cur)), (p ->> 'amount')::bigint, coalesce((p ->> 'fx_rate')::numeric, 1), (p ->> 'amount_base')::bigint,
          coalesce(p ->> 'method', 'upi'), coalesce((p ->> 'paid_at')::timestamptz, now()), nullif(p ->> 'reference', ''), nullif(p ->> 'proof_path', ''),
          v_status, coalesce(p ->> 'note', ''), (p ->> 'reverses_id')::uuid, v_key, (select auth.uid()))
  returning * into s;
  if s.amount_base <> public.trip_convert(s.amount, s.fx_rate, s.currency, v_cur) then
    perform public.trip_fail('PT422', 'The converted amount does not match the exchange rate.');
  end if;
  insert into public.trip_settlement_events (settlement_id, from_status, to_status, note, actor_id) values (s.id, null, s.status, s.note, (select auth.uid()));
  perform public.trip_log(v_trip, case when s.reverses_id is null then 'settlement_recorded' else 'settlement_reversed' end, 'settlement', s.id, '', null, to_jsonb(s));
  perform public.trip_notify(v_trip,
    case when s.status = 'pending' then 'Please confirm a payment' else 'Payment recorded' end,
    public.trip_actor_name(v_trip) || ' recorded a settlement',
    '/trips/' || v_trip || '/settle/history',
    case when s.status = 'pending' then (select user_id from public.trip_members where id = v_to) else null end);
  return public.trip_idem_store(v_key, 'record_settlement', jsonb_build_object('id', s.id, 'status', s.status));
end;
$$;

create or replace function public.trip_set_settlement_status(p_id uuid, p_status text, p_note text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.trip_settlements;
  v_role text;
  me uuid := (select auth.uid());
  is_payer boolean;
  ok boolean;
begin
  select * into s from public.trip_settlements where id = p_id for update;
  if not found then perform public.trip_fail('PT404', 'Settlement not found.'); end if;
  v_role := public.trip_assert_writable(s.trip_id, 'guest');
  if s.status = p_status then return jsonb_build_object('id', s.id, 'status', s.status); end if;
  is_payer := exists (select 1 from public.trip_members m where m.id = s.from_member_id and m.user_id = me);
  ok := case
    when s.status = 'completed' then false -- completed records are corrected by a reversal, never edited
    when p_status = 'completed' then s.status in ('pending', 'disputed') and public.trip_can_confirm(s.trip_id, s.to_member_id)
    when p_status = 'disputed' then s.status = 'pending' and (public.trip_can_confirm(s.trip_id, s.to_member_id) or is_payer or v_role = 'admin')
    when p_status = 'cancelled' then s.status in ('pending', 'disputed') and (s.created_by = me or is_payer or v_role = 'admin')
    when p_status = 'pending' then s.status = 'disputed' and (s.created_by = me or is_payer or v_role = 'admin')
    else false end;
  if not ok then perform public.trip_fail('PT403', 'You cannot change this settlement to that status.'); end if;
  update public.trip_settlements set status = p_status where id = p_id;
  insert into public.trip_settlement_events (settlement_id, from_status, to_status, note, actor_id) values (p_id, s.status, p_status, coalesce(p_note, ''), me);
  perform public.trip_log(s.trip_id, 'settlement_' || p_status, 'settlement', p_id, coalesce(p_note, ''), jsonb_build_object('status', s.status), jsonb_build_object('status', p_status, 'amount_base', s.amount_base, 'from_member_id', s.from_member_id, 'to_member_id', s.to_member_id));
  perform public.trip_notify(s.trip_id, 'Settlement ' || p_status, public.trip_actor_name(s.trip_id) || ' marked a settlement ' || p_status, '/trips/' || s.trip_id || '/settle/history');
  return jsonb_build_object('id', p_id, 'status', p_status);
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Balances: the server-side source of truth (same formula as the app's engine).

create or replace function public.trip_balances(p_trip uuid)
returns table (member_id uuid, paid bigint, share bigint, settled_out bigint, settled_in bigint, net bigint)
language sql stable security definer set search_path = '' as $$
  with counted as (
    select e.id from public.trip_expenses e
    where e.trip_id = p_trip and e.deleted_at is null and public.is_trip_member(p_trip)
      and not exists (select 1 from public.trip_expense_payers x where x.expense_id = e.id and x.status <> 'paid')
  ),
  p as (select x.member_id, sum(x.amount_base) v from public.trip_expense_payers x join counted c on c.id = x.expense_id group by 1),
  s as (select x.member_id, sum(x.share_base) v from public.trip_expense_splits x join counted c on c.id = x.expense_id group by 1),
  so as (select from_member_id member_id, sum(amount_base) v from public.trip_settlements where trip_id = p_trip and status = 'completed' group by 1),
  si as (select to_member_id member_id, sum(amount_base) v from public.trip_settlements where trip_id = p_trip and status = 'completed' group by 1)
  select m.id,
         coalesce(p.v, 0)::bigint, coalesce(s.v, 0)::bigint, coalesce(so.v, 0)::bigint, coalesce(si.v, 0)::bigint,
         (coalesce(p.v, 0) - coalesce(s.v, 0) + coalesce(so.v, 0) - coalesce(si.v, 0))::bigint
  from public.trip_members m
  left join p on p.member_id = m.id left join s on s.member_id = m.id
  left join so on so.member_id = m.id left join si on si.member_id = m.id
  where m.trip_id = p_trip and public.is_trip_member(p_trip)
  order by m.sort_order, m.id;
$$;

-- ---------------------------------------------------------------------------------------
-- Row Level Security

alter table public.trips enable row level security;
create policy trips_select on public.trips for select to authenticated using (public.is_trip_member(id) or created_by = (select auth.uid()));
create policy trips_insert on public.trips for insert to authenticated with check (created_by = (select auth.uid()) and status <> 'archived');
create policy trips_update on public.trips for update to authenticated using (public.trip_role(id) = 'admin') with check (public.trip_role(id) = 'admin');

alter table public.trip_members enable row level security;
create policy trip_members_select on public.trip_members for select to authenticated using (public.is_trip_member(trip_id));

alter table public.trip_invitations enable row level security;
create policy trip_invitations_select on public.trip_invitations for select to authenticated using (public.trip_role(trip_id) = 'admin');

alter table public.trip_expenses enable row level security;
create policy trip_expenses_select on public.trip_expenses for select to authenticated using (public.is_trip_member(trip_id));

alter table public.trip_expense_payers enable row level security;
create policy trip_expense_payers_select on public.trip_expense_payers for select to authenticated
  using (exists (select 1 from public.trip_expenses e where e.id = expense_id and public.is_trip_member(e.trip_id)));

alter table public.trip_expense_splits enable row level security;
create policy trip_expense_splits_select on public.trip_expense_splits for select to authenticated
  using (exists (select 1 from public.trip_expenses e where e.id = expense_id and public.is_trip_member(e.trip_id)));

alter table public.trip_settlements enable row level security;
create policy trip_settlements_select on public.trip_settlements for select to authenticated using (public.is_trip_member(trip_id));

alter table public.trip_settlement_events enable row level security;
create policy trip_settlement_events_select on public.trip_settlement_events for select to authenticated
  using (exists (select 1 from public.trip_settlements s where s.id = settlement_id and public.is_trip_member(s.trip_id)));

alter table public.trip_receipts enable row level security;
create policy trip_receipts_select on public.trip_receipts for select to authenticated using (public.is_trip_member(trip_id));
create policy trip_receipts_insert on public.trip_receipts for insert to authenticated
  with check (created_by = (select auth.uid()) and public.trip_role(trip_id) in ('admin', 'member') and storage_path like trip_id::text || '/%');
create policy trip_receipts_update on public.trip_receipts for update to authenticated
  using (created_by = (select auth.uid()) or public.trip_role(trip_id) = 'admin')
  with check (created_by = (select auth.uid()) or public.trip_role(trip_id) = 'admin');

alter table public.trip_activity_logs enable row level security;
create policy trip_activity_select on public.trip_activity_logs for select to authenticated using (public.is_trip_member(trip_id));

alter table public.trip_budgets enable row level security;
create policy trip_budgets_select on public.trip_budgets for select to authenticated using (public.is_trip_member(trip_id));
create policy trip_budgets_write on public.trip_budgets for all to authenticated using (public.trip_role(trip_id) = 'admin') with check (public.trip_role(trip_id) = 'admin');

alter table public.trip_idempotency enable row level security; -- server-only

-- Table privileges (newer projects grant nothing by default; see 0008).
grant select, insert, update on public.trips to authenticated;
grant select on public.trip_members, public.trip_invitations, public.trip_expenses, public.trip_expense_payers, public.trip_expense_splits,
  public.trip_settlements, public.trip_settlement_events, public.trip_activity_logs to authenticated;
grant select, insert, update on public.trip_receipts to authenticated;
grant select, insert, update, delete on public.trip_budgets to authenticated;

-- Function privileges: callable by signed-in users only; internal helpers are not callable at all.
revoke execute on function public.trip_fail(text, text), public.trip_log(uuid, text, text, uuid, text, jsonb, jsonb), public.trip_notify(uuid, text, text, text, uuid),
  public.trip_idem_seen(uuid), public.trip_idem_store(uuid, text, jsonb), public.trip_assert_writable(uuid, text), public.trip_actor_name(uuid),
  public.trips_after_insert(), public.trips_before_update(), public.trips_after_update() from public, anon, authenticated;
revoke execute on function public.trip_role(uuid), public.is_trip_member(uuid), public.trip_folder_member(text), public.trip_can_confirm(uuid, uuid),
  public.trip_save_member(jsonb), public.trip_remove_member(uuid), public.trip_my_invitations(), public.trip_respond_invitation(uuid, boolean),
  public.trip_save_expense(jsonb), public.trip_delete_expense(uuid, int, uuid), public.trip_record_settlement(jsonb),
  public.trip_set_settlement_status(uuid, text, text), public.trip_balances(uuid) from public, anon;
grant execute on function public.trip_role(uuid), public.is_trip_member(uuid), public.trip_folder_member(text), public.trip_can_confirm(uuid, uuid),
  public.trip_save_member(jsonb), public.trip_remove_member(uuid), public.trip_my_invitations(), public.trip_respond_invitation(uuid, boolean),
  public.trip_save_expense(jsonb), public.trip_delete_expense(uuid, int, uuid), public.trip_record_settlement(jsonb),
  public.trip_set_settlement_status(uuid, text, text), public.trip_balances(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------
-- Storage: receipts, payment proofs and trip covers, at `{trip_id}/{uuid}.{ext}`.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trip-receipts', 'trip-receipts', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "trip members read receipts" on storage.objects for select to authenticated
  using (bucket_id = 'trip-receipts' and public.trip_folder_member(name));
create policy "trip members upload receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-receipts' and public.trip_folder_member(name));
-- No update/delete: receipts are evidence; they are hidden (trip_receipts.deleted_at), not destroyed.
