-- Nexora · 0032 · phone push for every in-app notification
--
-- Each new notifications row (chat replies, admin messages, update available, password
-- requests, ...) also goes to the user's phones through Firebase. An AFTER INSERT trigger posts
-- the row id to the push-send edge function with pg_net. push-send runs without a JWT, so it
-- only receives an id: push_claim() hands out a row once (push_sent_at), and only within ten
-- minutes of it being created, so a repeated or outside call can never send it again.

create extension if not exists pg_net;

alter table public.notifications add column if not exists push_sent_at timestamptz;

-- A device token belongs to whoever signed in on that phone last, never to two users.
create or replace function public.register_push_token(p_token text, p_platform text default 'android')
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_token is null or length(p_token) < 20 or length(p_token) > 4096 then raise exception 'bad token'; end if;
  delete from public.device_tokens where fcm_token = p_token and user_id <> auth.uid();
  insert into public.device_tokens (user_id, fcm_token, platform)
  values (auth.uid(), p_token, coalesce(nullif(p_platform, ''), 'android'))
  on conflict (fcm_token) do update set updated_at = now();
end;
$$;
revoke execute on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- On sign-out: this phone stops getting the user's notifications.
create or replace function public.unregister_push_token(p_token text)
returns void
language sql security definer set search_path = '' as $$
  delete from public.device_tokens where fcm_token = p_token and user_id = auth.uid();
$$;
revoke execute on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text) to authenticated;

-- push-send: claims one notification (once) and returns what to send and where.
create or replace function public.push_claim(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n public.notifications;
begin
  update public.notifications
     set push_sent_at = now()
   where id = p_id and push_sent_at is null and deleted_at is null and read_at is null
     and created_at > now() - interval '10 minutes'
  returning * into n;
  if n.id is null then return null; end if;
  return jsonb_build_object(
    'title', n.title,
    'body', n.body,
    'link', n.link,
    'tokens', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'token', t.fcm_token)) from public.device_tokens t where t.user_id = n.user_id), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.push_claim(uuid) from public, anon, authenticated;
grant execute on function public.push_claim(uuid) to service_role;

-- push-send: Firebase said the token is gone (app uninstalled / data cleared).
create or replace function public.push_drop_token(p_id uuid)
returns void
language sql security definer set search_path = '' as $$
  delete from public.device_tokens where id = p_id;
$$;
revoke execute on function public.push_drop_token(uuid) from public, anon, authenticated;
grant execute on function public.push_drop_token(uuid) to service_role;

create or replace function public.notifications_push()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  base text;
begin
  -- Only users with a registered phone; never let a push problem block the notification.
  if exists (select 1 from public.device_tokens where user_id = new.user_id) then
    begin
      begin
        base := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
      exception when others then
        base := null;
      end;
      base := coalesce(base, 'https://qtfhahmvycvyrhjjwfss.supabase.co');
      perform net.http_post(
        url := base || '/functions/v1/push-send',
        headers := jsonb_build_object('Content-Type', 'application/json'),
        body := jsonb_build_object('id', new.id),
        timeout_milliseconds := 10000
      );
    exception when others then
      raise warning 'push-send not queued: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
revoke execute on function public.notifications_push() from public, anon, authenticated;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push
  after insert on public.notifications
  for each row execute function public.notifications_push();
