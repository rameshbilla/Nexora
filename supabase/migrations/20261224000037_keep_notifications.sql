-- Notifications are kept until the user deletes them (Profile → Notifications → history).
-- Before: every notification was deleted 90 days after it was sent. Now only notifications the
-- user deleted (soft delete) are purged, 30 days later, like transactions and bills.
-- The rest of run_retention() is unchanged from migration 0006.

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
  delete from public.notifications where deleted_at < now() - interval '30 days';
  -- Logs and housekeeping.
  delete from public.ai_processing_logs where created_at < now() - interval '180 days';
  delete from public.reminders where done and updated_at < now() - interval '90 days';
  delete from public.audit_logs where created_at < now() - interval '2 years';
  delete from public.rate_limits where window_start < now() - interval '2 days';
  delete from public.oauth_states where expires_at < now();
end;
$$;
revoke execute on function public.run_retention() from public, anon, authenticated;
grant execute on function public.run_retention() to service_role;
