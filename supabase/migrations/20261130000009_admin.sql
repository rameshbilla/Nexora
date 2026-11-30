-- Nexora · 0009 · Admin console support
-- Read-only overview for the admin screen. Only the `admin` Edge Function (service role)
-- can call these; app users (anon / authenticated) cannot. The overview returns account
-- metadata and activity counts only, never message text or transaction details.

-- Brute-force guard for the admin login (keyed by a hash of the caller's IP, plus a global bucket).
create table public.admin_login_attempts (
  bucket text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (bucket, window_start)
);
alter table public.admin_login_attempts enable row level security;

create or replace function public.admin_login_attempt(p_bucket text, p_limit int, p_window interval)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / extract(epoch from p_window)) * extract(epoch from p_window));
  n int;
begin
  delete from public.admin_login_attempts where window_start < now() - interval '1 day';
  insert into public.admin_login_attempts as a (bucket, window_start, hits)
  values (p_bucket, w, 1)
  on conflict (bucket, window_start) do update set hits = a.hits + 1
  returning hits into n;
  return n <= p_limit;
end;
$$;
revoke execute on function public.admin_login_attempt(text, int, interval) from public, anon, authenticated;
grant execute on function public.admin_login_attempt(text, int, interval) to service_role;

create or replace function public.admin_overview()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with u as (
    select au.id, au.email::text as email, au.created_at, au.last_sign_in_at, au.email_confirmed_at,
           coalesce(p.full_name, '') as full_name, coalesce(p.plan, 'free') as plan
    from auth.users au
    left join public.profiles p on p.id = au.id
    where au.deleted_at is null
  ),
  per_user as (
    select
      u.id, u.email, u.full_name, u.plan, u.created_at, u.last_sign_in_at,
      (u.email_confirmed_at is not null) as confirmed,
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
      'confirmed', (select count(*) from u where email_confirmed_at is not null),
      'premium', (select count(*) from u where plan = 'premium'),
      'new_today', (select count(*) from u where created_at >= date_trunc('day', now())),
      'new_7d', (select count(*) from u where created_at > now() - interval '7 days'),
      'new_30d', (select count(*) from u where created_at > now() - interval '30 days'),
      'active_1d', (select count(*) from per_user where last_active > now() - interval '1 day'),
      'active_7d', (select count(*) from per_user where last_active > now() - interval '7 days'),
      'active_30d', (select count(*) from per_user where last_active > now() - interval '30 days'),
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
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object('at', e.created_at, 'action', e.action, 'email', e.email) order by e.created_at desc), '[]'::jsonb)
      from (
        select a.created_at, a.action, au.email::text as email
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
