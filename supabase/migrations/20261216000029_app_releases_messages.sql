-- Nexora · 0029 · App updates with release notes, and messages from the super admin.
--
-- 1. app_releases: every published APK with its "what's new" notes. The app reads the releases
--    newer than its own version and offers the update; publish_app_release() (service role,
--    run by scripts/release.mjs) adds a release, moves latest_app_version (and min_app_version
--    for a required update) and puts an "Update available" notification in every inbox.
-- 2. app-releases storage bucket: public, holds the APK files the update screen downloads.
-- 3. send_admin_message(): the super admin's message to one, some or all users, delivered to
--    their notification bell (called by the user-admin Edge Function after checking the role).
-- service_role has no table grants in this project, so the writes go through definer functions.

-- 1 ----------------------------------------------------------------------------------------
create table if not exists public.app_releases (
  version text primary key check (version ~ '^\d+\.\d+\.\d+$'),
  notes text not null check (char_length(notes) between 1 and 4000),
  apk_url text not null check (apk_url ~ '^https://'),
  mandatory boolean not null default false,
  released_at timestamptz not null default now()
);
alter table public.app_releases enable row level security;
revoke all on public.app_releases from anon, authenticated;

/** Releases newer than p_version, newest first (what the update screen lists). */
create or replace function public.app_releases_since(p_version text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'version', r.version, 'notes', r.notes, 'apk_url', r.apk_url, 'mandatory', r.mandatory, 'released_at', r.released_at)
         order by public.semver_parts(r.version) desc), '[]'::jsonb)
    from public.app_releases r
   where public.semver_parts(r.version) > public.semver_parts(coalesce(nullif(p_version, ''), '0.0.0'));
$$;
revoke execute on function public.app_releases_since(text) from public;
grant execute on function public.app_releases_since(text) to anon, authenticated;

create or replace function public.publish_app_release(p_version text, p_notes text, p_apk_url text, p_mandatory boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  n int;
  v_first text := split_part(trim(p_notes), E'\n', 1);
begin
  insert into public.app_releases (version, notes, apk_url, mandatory)
  values (p_version, trim(p_notes), p_apk_url, coalesce(p_mandatory, false))
  on conflict (version) do update set notes = excluded.notes, apk_url = excluded.apk_url, mandatory = excluded.mandatory;

  update public.app_settings set value = to_jsonb(p_version) where key = 'latest_app_version';
  update public.app_settings set value = to_jsonb('Nexora ' || p_version || ' is available. Tap to see what''s new and update.')
   where key = 'update_message';
  if coalesce(p_mandatory, false) then
    update public.app_settings set value = to_jsonb(p_version) where key = 'min_app_version';
  end if;

  insert into public.notifications (user_id, channel, title, body, link)
  select pr.id, 'in_app', 'Update available · Nexora ' || p_version,
         left(regexp_replace(v_first, '^\s*[-*•]\s*', ''), 200) || ' Tap to see everything new and update.',
         '/update'
    from public.profiles pr join auth.users au on au.id = pr.id and au.deleted_at is null;
  get diagnostics n = row_count;
  return jsonb_build_object('version', p_version, 'notified', n);
end;
$$;
revoke execute on function public.publish_app_release(text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.publish_app_release(text, text, text, boolean) to service_role;

-- 2 ----------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('app-releases', 'app-releases', true, 52428800, array['application/vnd.android.package-archive', 'application/octet-stream'])
on conflict (id) do nothing;

-- 3 ----------------------------------------------------------------------------------------
/** p_user_ids null or empty = every user. Returns how many inboxes received it. */
create or replace function public.send_admin_message(p_user_ids uuid[], p_title text, p_body text)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if coalesce(trim(p_title), '') = '' or char_length(p_title) > 120 or char_length(coalesce(p_body, '')) > 2000 then
    raise exception 'invalid message' using errcode = '22023';
  end if;
  insert into public.notifications (user_id, channel, title, body, link)
  select pr.id, 'in_app', trim(p_title), trim(coalesce(p_body, '')), null
    from public.profiles pr join auth.users au on au.id = pr.id and au.deleted_at is null
   where coalesce(cardinality(p_user_ids), 0) = 0 or pr.id = any (p_user_ids);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.send_admin_message(uuid[], text, text) from public, anon, authenticated;
grant execute on function public.send_admin_message(uuid[], text, text) to service_role;
