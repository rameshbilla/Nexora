-- Nexora · 0028 · "Forgot password" requests for username accounts.
--
-- The password-help Edge Function (no sign-in) calls request_password_help() with the service-role
-- key. It finds the username account and puts an in-app notification in every super admin's
-- inbox (auth.users.raw_app_meta_data ->> 'role' = 'super_admin'). The notification opens
-- /admin/password-request/<user id>, where the admin resets the password.
-- service_role has no table grants in this project, so the work happens in this definer function.

create or replace function public.request_password_help(p_username text, p_message text)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_username text := lower(trim(coalesce(p_username, '')));
  v_message text := left(trim(coalesce(p_message, '')), 300);
  v_user uuid;
  v_name text;
  v_who text;
  n int;
begin
  if v_username !~ '^[a-z0-9][a-z0-9._]{2,29}$' then
    return 0;
  end if;

  select au.id, coalesce(pr.full_name, '') into v_user, v_name
    from auth.users au left join public.profiles pr on pr.id = au.id
   where lower(au.email) = v_username || '@users.nexora.app' and au.deleted_at is null
   limit 1;
  if v_user is null then
    return 0;
  end if;

  v_who := case when v_name <> '' then v_name || ' (@' || v_username || ')' else '@' || v_username end;

  insert into public.notifications (user_id, channel, title, body, link)
  select au.id, 'in_app',
         'Password reset request · @' || v_username,
         v_who || ' forgot their password and asked you to reset it.'
           || case when v_message <> '' then ' Message: “' || v_message || '”' else '' end,
         '/admin/password-request/' || v_user::text
    from auth.users au
   where au.raw_app_meta_data ->> 'role' = 'super_admin' and au.deleted_at is null and au.id <> v_user;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.request_password_help(text, text) from public, anon, authenticated;
grant execute on function public.request_password_help(text, text) to service_role;
