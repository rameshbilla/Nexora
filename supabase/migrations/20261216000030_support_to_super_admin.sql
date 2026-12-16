-- Nexora · 0030 · Support requests reach the super admin in the mobile app.
--
-- 1. A new ticket, or a user's reply on one, puts a notification in every super admin's bell
--    (auth.users.raw_app_meta_data ->> 'role' = 'super_admin'); it opens /admin/support/<ticket>.
-- 2. admin_app_tickets() / admin_app_ticket() / admin_app_ticket_reply(): the super admin's
--    support inbox, called by the user-admin Edge Function (service role) after it checks the
--    caller's role. A reply is a ticket event by 'admin' (author_admin_id stays null: the super
--    admin is an app user, not an Admin Console account) and notifies the ticket's owner.
-- service_role has no table grants in this project, so everything goes through definer functions.

-- 1 ----------------------------------------------------------------------------------------
create or replace function public.notify_super_admins(p_title text, p_body text, p_link text, p_except uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, channel, title, body, link)
  select au.id, 'in_app', left(p_title, 200), left(p_body, 1000), p_link
    from auth.users au join public.profiles pr on pr.id = au.id
   where au.raw_app_meta_data ->> 'role' = 'super_admin' and au.deleted_at is null
     and au.id is distinct from p_except;
$$;
revoke execute on function public.notify_super_admins(text, text, text, uuid) from public, anon, authenticated;

create or replace function public.support_ticket_who(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((
    select coalesce(nullif(pr.full_name, ''), nullif(split_part(pr.email, '@', 1), ''), 'A user')
           || case when pr.email like '%@users.nexora.app' then ' (@' || split_part(pr.email, '@', 1) || ')' else '' end
      from public.profiles pr where pr.id = p_user), 'A user');
$$;
revoke execute on function public.support_ticket_who(uuid) from public, anon, authenticated;

create or replace function public.support_ticket_notify_new()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'app' then
    perform public.notify_super_admins(
      'Support request #' || new.number || ' · ' || new.subject,
      public.support_ticket_who(new.user_id) || ': ' || left(coalesce(nullif(new.description, ''), new.subject), 300),
      '/admin/support/' || new.id::text,
      new.user_id);
  end if;
  return new;
end;
$$;
drop trigger if exists support_ticket_notify_new on public.support_tickets;
create trigger support_ticket_notify_new after insert on public.support_tickets
  for each row execute function public.support_ticket_notify_new();

create or replace function public.support_event_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets;
begin
  if new.author_type = 'user' and new.kind = 'comment' then
    select * into t from public.support_tickets where id = new.ticket_id;
    perform public.notify_super_admins(
      'New reply on #' || t.number || ' · ' || t.subject,
      public.support_ticket_who(t.user_id) || ': ' || left(new.body, 300),
      '/admin/support/' || t.id::text,
      t.user_id);
    -- A user writing again reopens a ticket that was waiting for them or resolved.
    if t.status in ('waiting_user', 'resolved') then
      update public.support_tickets set status = 'open', resolved_at = null where id = t.id;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists support_event_notify on public.support_ticket_events;
create trigger support_event_notify after insert on public.support_ticket_events
  for each row execute function public.support_event_notify();

-- 2 ----------------------------------------------------------------------------------------
create or replace function public.admin_app_tickets(p_status text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.last_at desc), '[]'::jsonb) from (
    select t.id, t.number, t.subject, t.category, t.status, t.created_at,
           public.support_ticket_who(t.user_id) as who,
           coalesce((select max(e.at) from public.support_ticket_events e where e.ticket_id = t.id), t.created_at) as last_at,
           (select e.author_type from public.support_ticket_events e where e.ticket_id = t.id and e.kind = 'comment' order by e.at desc limit 1) as last_author
      from public.support_tickets t
     where case coalesce(p_status, 'active')
             when 'active' then t.status in ('open', 'in_progress', 'waiting_user')
             when 'all' then true
             else t.status = p_status end
     order by t.created_at desc
     limit 200
  ) x;
$$;

create or replace function public.admin_app_ticket(p_ticket uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when t.id is null then null else jsonb_build_object(
    'ticket', jsonb_build_object('id', t.id, 'number', t.number, 'subject', t.subject, 'description', t.description,
                                 'category', t.category, 'status', t.status, 'created_at', t.created_at, 'user_id', t.user_id,
                                 'who', public.support_ticket_who(t.user_id)),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'at', e.at, 'author_type', e.author_type, 'kind', e.kind,
                                                            'body', e.body, 'internal', e.internal, 'from_value', e.from_value, 'to_value', e.to_value)
                                         order by e.at)
                          from public.support_ticket_events e where e.ticket_id = t.id), '[]'::jsonb)
  ) end
  from (select p_ticket as id) k left join public.support_tickets t on t.id = k.id;
$$;

/** Adds the super admin's reply (optional) and/or a new status; notifies the ticket's owner. */
create or replace function public.admin_app_ticket_reply(p_ticket uuid, p_body text, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t public.support_tickets;
  v_body text := left(trim(coalesce(p_body, '')), 5000);
  v_status text := nullif(p_status, '');
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null then
    raise exception 'ticket not found' using errcode = 'P0002';
  end if;
  if v_status is not null and v_status not in ('open', 'in_progress', 'waiting_user', 'resolved', 'closed') then
    raise exception 'invalid status' using errcode = '22023';
  end if;

  if v_body <> '' then
    insert into public.support_ticket_events (ticket_id, author_type, kind, body) values (t.id, 'admin', 'comment', v_body);
    -- A reply without an explicit status waits for the user.
    v_status := coalesce(v_status, case when t.status in ('open', 'in_progress') then 'waiting_user' else null end);
  end if;
  if v_status is not null and v_status <> t.status then
    insert into public.support_ticket_events (ticket_id, author_type, kind, from_value, to_value) values (t.id, 'admin', 'status', t.status, v_status);
    update public.support_tickets
       set status = v_status,
           resolved_at = case when v_status = 'resolved' then now() else resolved_at end,
           closed_at = case when v_status = 'closed' then now() else closed_at end
     where id = t.id;
  end if;

  if t.user_id is not null and (v_body <> '' or v_status in ('resolved', 'closed')) then
    insert into public.notifications (user_id, channel, title, body, link)
    values (t.user_id, 'in_app',
            case when v_body <> '' then 'Support replied · #' || t.number else 'Request #' || t.number || ' ' || v_status end,
            case when v_body <> '' then left(v_body, 300) else t.subject end,
            '/settings/support/' || t.id::text);
  end if;
  return public.admin_app_ticket(t.id);
end;
$$;

revoke execute on function public.admin_app_tickets(text) from public, anon, authenticated;
revoke execute on function public.admin_app_ticket(uuid) from public, anon, authenticated;
revoke execute on function public.admin_app_ticket_reply(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_app_tickets(text) to service_role;
grant execute on function public.admin_app_ticket(uuid) to service_role;
grant execute on function public.admin_app_ticket_reply(uuid, text, text) to service_role;
