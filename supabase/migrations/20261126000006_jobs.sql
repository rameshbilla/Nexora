-- Nexora · 0006 · scheduled jobs (pg_cron) and retention
-- Jobs that call Edge Functions read the project URL and service key from Supabase Vault:
--   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
--   select vault.create_secret('<service-role-key>', 'service_role_key');
-- (run once per environment; never commit these values)

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Retention, mirrored in the privacy policy.
create or replace function public.run_retention()
returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- OTPs: 48 hours, hard delete.
  delete from public.otp_codes where expires_at <= now();
  -- Message previews: per-user setting (30–365 days).
  delete from public.messages m
  using public.user_settings s
  where s.user_id = m.user_id and m.received_at < now() - make_interval(days => s.snippet_retention_days);
  delete from public.messages m
  where m.received_at < now() - interval '180 days'
    and not exists (select 1 from public.user_settings s where s.user_id = m.user_id);
  -- Soft-deleted rows: purge after 30 days.
  delete from public.transactions where deleted_at < now() - interval '30 days';
  delete from public.bills where deleted_at < now() - interval '30 days';
  delete from public.messages where deleted_at < now() - interval '30 days';
  -- Logs and housekeeping.
  delete from public.ai_processing_logs where created_at < now() - interval '180 days';
  delete from public.notifications where sent_at < now() - interval '90 days';
  delete from public.reminders where done and updated_at < now() - interval '90 days';
  delete from public.audit_logs where created_at < now() - interval '2 years';
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from public.oauth_states where expires_at < now();
end;
$$;
revoke execute on function public.run_retention() from public, anon, authenticated;

create or replace function public.invoke_edge_function(p_name text, p_body jsonb default '{}')
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  key text := (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key');
begin
  if url is null or key is null then
    raise warning 'project_url / service_role_key missing from vault; skipping %', p_name;
    return null;
  end if;
  return net.http_post(
    url := url || '/functions/v1/' || p_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || key),
    body := p_body,
    timeout_milliseconds := 30000
  );
end;
$$;
revoke execute on function public.invoke_edge_function(text, jsonb) from public, anon, authenticated;

select cron.schedule('nexora-otp-purge', '5 * * * *', $$ delete from public.otp_codes where expires_at <= now() $$);
select cron.schedule('nexora-retention', '30 20 * * *', $$ select public.run_retention() $$); -- 02:00 IST
select cron.schedule('nexora-email-sync', '*/15 * * * *', $$ select public.invoke_edge_function('email-sync', '{"mode":"scheduled"}') $$);
select cron.schedule('nexora-notify', '*/15 * * * *', $$ select public.invoke_edge_function('notification-dispatch', '{}') $$);
