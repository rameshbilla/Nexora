-- Nexora · 0018 · Sign-up with email or mobile number + OTP, tracked for the admin console.
--
-- 1. profiles.phone: the mobile number of accounts created with one (copied from auth.users).
-- 2. auth_events: sign-ups, OTP sent / re-sent / verified / failed, sign-ins and sign-outs, as
--    reported by the app through log_auth_event(). OTP codes are never stored here.
-- 3. admin_overview(): adds phone, sign-up method, verification and OTP activity per user, OTP
--    totals and the latest auth events.

-- 1 ----------------------------------------------------------------------------------------
alter table public.profiles add column if not exists phone text;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    case when coalesce(new.phone, '') = '' then null when new.phone like '+%' then new.phone else '+' || new.phone end
  );
  return new;
end;
$$;

-- Keep profiles.phone / email in step when the user adds or changes them in auth.
create or replace function public.sync_profile_contact()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.phone is distinct from old.phone or new.email is distinct from old.email then
    update public.profiles
       set phone = case when coalesce(new.phone, '') = '' then null when new.phone like '+%' then new.phone else '+' || new.phone end,
           email = coalesce(new.email, '')
     where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_contact_changed on auth.users;
create trigger on_auth_user_contact_changed
  after update of phone, email on auth.users
  for each row execute function public.sync_profile_contact();

update public.profiles p
   set phone = case when au.phone like '+%' then au.phone else '+' || au.phone end
  from auth.users au
 where au.id = p.id and coalesce(au.phone, '') <> '' and p.phone is null;

-- Users may not edit their own phone (it comes from verified auth data).
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.plan := old.plan;
    new.email := old.email;
    new.phone := old.phone;
    new.id := old.id;
  end if;
  return new;
end;
$$;

-- 2 ----------------------------------------------------------------------------------------
create table if not exists public.auth_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  event text not null check (event in ('signup_started', 'otp_sent', 'otp_resent', 'otp_verified', 'otp_failed', 'signed_in', 'sign_in_failed', 'signed_out')),
  channel text not null check (channel in ('email', 'phone', 'google')),
  identifier text check (char_length(identifier) <= 254),
  detail text check (char_length(detail) <= 120),
  ip text check (char_length(ip) <= 64),
  user_agent text check (char_length(user_agent) <= 200)
);
create index if not exists auth_events_at on public.auth_events (at desc);
create index if not exists auth_events_identifier on public.auth_events (identifier, at desc);
create index if not exists auth_events_user on public.auth_events (user_id, at desc);

-- Only the server (admin function) reads it; the app writes through log_auth_event().
alter table public.auth_events enable row level security;
revoke all on public.auth_events from anon, authenticated;

/**
 * Records one sign-up / sign-in event. Callable before signing in (anon), so it is strictly
 * validated and rate limited per IP and per email / mobile number. The account is taken from the
 * caller's session when there is one, else looked up from the email / mobile number.
 */
create or replace function public.log_auth_event(p_event text, p_channel text, p_identifier text, p_detail text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  headers json := coalesce(nullif(current_setting('request.headers', true), '')::json, '{}'::json);
  v_ip text := left(split_part(coalesce(headers ->> 'x-forwarded-for', headers ->> 'cf-connecting-ip', ''), ',', 1), 64);
  v_id text := lower(left(trim(coalesce(p_identifier, '')), 254));
  v_user uuid := auth.uid();
begin
  if p_event not in ('signup_started', 'otp_sent', 'otp_resent', 'otp_verified', 'otp_failed', 'signed_in', 'sign_in_failed', 'signed_out')
     or p_channel not in ('email', 'phone', 'google') then
    return;
  end if;
  if not public.admin_login_attempt('authlog:ip:' || md5(coalesce(v_ip, '')), 120, interval '15 minutes')
     or not public.admin_login_attempt('authlog:id:' || md5(v_id), 40, interval '15 minutes') then
    return;
  end if;
  if v_user is null and v_id <> '' then
    select au.id into v_user from auth.users au
     where (p_channel = 'email' and lower(au.email) = v_id)
        or (p_channel = 'phone' and au.phone = ltrim(v_id, '+'))
     limit 1;
  end if;
  insert into public.auth_events (user_id, event, channel, identifier, detail, ip, user_agent)
  values (v_user, p_event, p_channel, nullif(v_id, ''), left(p_detail, 120), nullif(trim(v_ip), ''), left(headers ->> 'user-agent', 200));
end;
$$;
revoke execute on function public.log_auth_event(text, text, text, text) from public;
grant execute on function public.log_auth_event(text, text, text, text) to anon, authenticated;

-- Keep 180 days of auth events.
create or replace function public.prune_auth_events()
returns void language sql security definer set search_path = '' as $$
  delete from public.auth_events where at < now() - interval '180 days';
$$;
revoke execute on function public.prune_auth_events() from public, anon, authenticated;

-- 3 ----------------------------------------------------------------------------------------
create or replace function public.admin_overview()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with u as (
    select au.id, coalesce(au.email::text, '') as email,
           case when coalesce(au.phone, '') = '' then null else '+' || ltrim(au.phone, '+') end as phone,
           au.created_at, au.last_sign_in_at, au.email_confirmed_at, au.phone_confirmed_at,
           coalesce(au.raw_app_meta_data ->> 'provider', case when coalesce(au.phone, '') <> '' then 'phone' else 'email' end) as method,
           coalesce(p.full_name, '') as full_name, coalesce(p.plan, 'free') as plan
    from auth.users au
    left join public.profiles p on p.id = au.id
    where au.deleted_at is null
  ),
  per_user as (
    select
      u.id, u.email, u.phone, u.method, u.full_name, u.plan, u.created_at, u.last_sign_in_at,
      (u.email_confirmed_at is not null or u.phone_confirmed_at is not null) as confirmed,
      (u.email_confirmed_at is not null) as email_verified,
      (u.phone_confirmed_at is not null) as phone_verified,
      coalesce(u.email_confirmed_at, u.phone_confirmed_at) as verified_at,
      (select count(*) from public.auth_events e where (e.user_id = u.id or e.identifier in (lower(u.email), u.phone)) and e.event in ('otp_sent', 'otp_resent')) as otp_sent,
      (select count(*) from public.auth_events e where (e.user_id = u.id or e.identifier in (lower(u.email), u.phone)) and e.event = 'otp_verified') as otp_verified,
      (select count(*) from public.auth_events e where (e.user_id = u.id or e.identifier in (lower(u.email), u.phone)) and e.event = 'otp_failed') as otp_failed,
      (select max(e.at) from public.auth_events e where (e.user_id = u.id or e.identifier in (lower(u.email), u.phone)) and e.event in ('otp_sent', 'otp_resent')) as last_otp_at,
      (select count(*) from public.transactions t where t.user_id = u.id and t.deleted_at is null) as transactions,
      (select count(*) from public.messages m where m.user_id = u.id and m.deleted_at is null) as messages,
      (select count(*) from public.messages m where m.user_id = u.id and m.deleted_at is null and m.channel = 'sms') as sms,
      (select count(*) from public.messages m where m.user_id = u.id and m.deleted_at is null and m.channel = 'email') as emails,
      (select count(*) from public.bills b where b.user_id = u.id and b.deleted_at is null) as bills,
      (select count(*) from public.bank_accounts ba where ba.user_id = u.id and ba.deleted_at is null) as accounts,
      (select count(*) from public.documents d where d.user_id = u.id and d.deleted_at is null) as documents,
      (select count(*) from public.device_tokens dt where dt.user_id = u.id) as devices,
      (select coalesce(jsonb_agg(distinct c.provider), '[]'::jsonb) from public.connected_accounts c
        where c.user_id = u.id and c.deleted_at is null and c.status <> 'disconnected') as mailboxes,
      (select coalesce(jsonb_agg(distinct c.consent_type), '[]'::jsonb) from public.consents c
        where c.user_id = u.id and c.deleted_at is null and c.granted and c.revoked_at is null) as consents,
      greatest(
        u.last_sign_in_at,
        (select max(t.updated_at) from public.transactions t where t.user_id = u.id),
        (select max(m.created_at) from public.messages m where m.user_id = u.id),
        (select max(a.created_at) from public.audit_logs a where a.user_id = u.id)
      ) as last_active
    from u
  )
  select jsonb_build_object(
    'generated_at', now(),
    'totals', jsonb_build_object(
      'users', (select count(*) from u),
      'confirmed', (select count(*) from u where email_confirmed_at is not null or phone_confirmed_at is not null),
      'unverified', (select count(*) from u where email_confirmed_at is null and phone_confirmed_at is null),
      'phone_users', (select count(*) from u where phone is not null),
      'email_users', (select count(*) from u where email <> ''),
      'premium', (select count(*) from u where plan = 'premium'),
      'new_today', (select count(*) from u where created_at >= date_trunc('day', now())),
      'new_7d', (select count(*) from u where created_at > now() - interval '7 days'),
      'new_30d', (select count(*) from u where created_at > now() - interval '30 days'),
      'active_1d', (select count(*) from per_user where last_active > now() - interval '1 day'),
      'active_7d', (select count(*) from per_user where last_active > now() - interval '7 days'),
      'active_30d', (select count(*) from per_user where last_active > now() - interval '30 days'),
      'otp_sent_today', (select count(*) from public.auth_events where event in ('otp_sent', 'otp_resent') and at >= date_trunc('day', now())),
      'otp_verified_today', (select count(*) from public.auth_events where event = 'otp_verified' and at >= date_trunc('day', now())),
      'otp_failed_today', (select count(*) from public.auth_events where event = 'otp_failed' and at >= date_trunc('day', now())),
      'sign_ins_today', (select count(*) from public.auth_events where event = 'signed_in' and at >= date_trunc('day', now())),
      'transactions', (select count(*) from public.transactions where deleted_at is null),
      'messages', (select count(*) from public.messages where deleted_at is null),
      'bills', (select count(*) from public.bills where deleted_at is null),
      'documents', (select count(*) from public.documents where deleted_at is null),
      'mailboxes', (select count(*) from public.connected_accounts where deleted_at is null and status <> 'disconnected'),
      'devices', (select count(*) from public.device_tokens)
    ),
    'signups', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'count', d.n) order by d.day), '[]'::jsonb)
      from (
        select gs::date as day, (select count(*) from u where u.created_at::date = gs::date) as n
        from generate_series(current_date - 29, current_date, interval '1 day') gs
      ) d
    ),
    'users', (select coalesce(jsonb_agg(to_jsonb(pu) order by pu.created_at desc), '[]'::jsonb) from per_user pu),
    'auth_events', (
      select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'event', e.event, 'channel', e.channel, 'identifier', e.identifier, 'detail', e.detail, 'ip', e.ip, 'user_id', e.user_id, 'name', p.full_name) order by e.at desc), '[]'::jsonb)
      from (select * from public.auth_events order by at desc limit 200) e
      left join public.profiles p on p.id = e.user_id
    ),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object('at', e.created_at, 'action', e.action, 'email', e.email) order by e.created_at desc), '[]'::jsonb)
      from (
        select a.created_at, a.action, coalesce(nullif(au.email::text, ''), '+' || au.phone) as email
        from public.audit_logs a
        left join auth.users au on au.id = a.user_id
        order by a.created_at desc
        limit 50
      ) e
    )
  );
$$;
revoke execute on function public.admin_overview() from public, anon, authenticated;
grant execute on function public.admin_overview() to service_role;

select cron.schedule('nexora-auth-events-prune', '45 20 * * *', $$ select public.prune_auth_events() $$); -- 02:15 IST
