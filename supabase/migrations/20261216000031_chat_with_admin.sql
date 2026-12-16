-- Nexora · 0031 · "Chat with admin".
--
-- A chat is a support ticket with the subject 'Chat with admin' (one open chat per user; the app
-- starts a new one after the admin closes it). Messages are ticket comments, so the super admin
-- answers in the same inbox (User management → Support) and the Admin Console still sees them.
--
-- Notifications no longer pile up: while a notification for the same conversation is still
-- unread, a new message updates it (latest text, time) instead of adding another. Chat messages
-- are titled "Message from <name>" / "Message from admin" and open the chat screens.

create or replace function public.support_is_chat(p_subject text)
returns boolean language sql immutable set search_path = '' as $$
  select p_subject = 'Chat with admin';
$$;

/** One unread notification per user and link: updated in place while it is unread. */
create or replace function public.notify_once(p_user uuid, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications
     set title = left(p_title, 200), body = left(p_body, 1000), sent_at = now()
   where user_id = p_user and link = p_link and read_at is null and deleted_at is null;
  if not found then
    insert into public.notifications (user_id, channel, title, body, link)
    values (p_user, 'in_app', left(p_title, 200), left(p_body, 1000), p_link);
  end if;
end;
$$;
revoke execute on function public.notify_once(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.notify_super_admins(p_title text, p_body text, p_link text, p_except uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  for a in
    select au.id from auth.users au join public.profiles pr on pr.id = au.id
     where au.raw_app_meta_data ->> 'role' = 'super_admin' and au.deleted_at is null and au.id is distinct from p_except
  loop
    perform public.notify_once(a, p_title, p_body, p_link);
  end loop;
end;
$$;
revoke execute on function public.notify_super_admins(text, text, text, uuid) from public, anon, authenticated;

-- A new chat is announced by its first message (support_event_notify), not by the empty ticket.
create or replace function public.support_ticket_notify_new()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'app' and not public.support_is_chat(new.subject) then
    perform public.notify_super_admins(
      'Support request #' || new.number || ' · ' || new.subject,
      public.support_ticket_who(new.user_id) || ': ' || left(coalesce(nullif(new.description, ''), new.subject), 300),
      '/admin/support/' || new.id::text,
      new.user_id);
  end if;
  return new;
end;
$$;

create or replace function public.support_event_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets;
begin
  if new.author_type = 'user' and new.kind = 'comment' then
    select * into t from public.support_tickets where id = new.ticket_id;
    if public.support_is_chat(t.subject) then
      perform public.notify_super_admins(
        'Message from ' || public.support_ticket_who(t.user_id), left(new.body, 300), '/admin/support/' || t.id::text, t.user_id);
    else
      perform public.notify_super_admins(
        'New reply on #' || t.number || ' · ' || t.subject,
        public.support_ticket_who(t.user_id) || ': ' || left(new.body, 300),
        '/admin/support/' || t.id::text,
        t.user_id);
    end if;
    -- A user writing again reopens a conversation that was waiting for them or resolved.
    if t.status in ('waiting_user', 'resolved') then
      update public.support_tickets set status = 'open', resolved_at = null where id = t.id;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.admin_app_ticket_reply(p_ticket uuid, p_body text, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t public.support_tickets;
  v_body text := left(trim(coalesce(p_body, '')), 5000);
  v_status text := nullif(p_status, '');
  v_chat boolean;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  if t.id is null then
    raise exception 'ticket not found' using errcode = 'P0002';
  end if;
  if v_status is not null and v_status not in ('open', 'in_progress', 'waiting_user', 'resolved', 'closed') then
    raise exception 'invalid status' using errcode = '22023';
  end if;
  v_chat := public.support_is_chat(t.subject);

  if v_body <> '' then
    insert into public.support_ticket_events (ticket_id, author_type, kind, body) values (t.id, 'admin', 'comment', v_body);
    -- A reply to a ticket waits for the user; a chat simply stays open.
    if not v_chat then
      v_status := coalesce(v_status, case when t.status in ('open', 'in_progress') then 'waiting_user' else null end);
    end if;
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
    if v_chat then
      perform public.notify_once(t.user_id,
        case when v_body <> '' then 'Message from admin' else 'Chat with admin ' || v_status end,
        case when v_body <> '' then left(v_body, 300) else 'Start a new chat any time.' end,
        '/chat');
    else
      perform public.notify_once(t.user_id,
        case when v_body <> '' then 'Support replied · #' || t.number else 'Request #' || t.number || ' ' || v_status end,
        case when v_body <> '' then left(v_body, 300) else t.subject end,
        '/settings/support/' || t.id::text);
    end if;
  end if;
  return public.admin_app_ticket(t.id);
end;
$$;
revoke execute on function public.admin_app_ticket_reply(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_app_ticket_reply(uuid, text, text) to service_role;
