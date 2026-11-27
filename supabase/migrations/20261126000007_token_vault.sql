-- Nexora · 0007 · OAuth refresh tokens in Supabase Vault
-- Only Edge Functions (service role) can call these; clients never see a token.

create or replace function public.store_oauth_token(p_user uuid, p_account uuid, p_email text, p_refresh_token text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  existing uuid;
  sid uuid;
begin
  select vault_secret_id into existing from public.connected_email_accounts where connected_account_id = p_account;
  if existing is not null then
    perform vault.update_secret(existing, p_refresh_token);
    sid := existing;
  else
    sid := vault.create_secret(p_refresh_token, 'oauth:' || p_account::text, 'Nexora mailbox refresh token');
    insert into public.connected_email_accounts (user_id, connected_account_id, email_address, vault_secret_id)
    values (p_user, p_account, p_email, sid);
  end if;
  return sid;
end;
$$;

create or replace function public.read_oauth_token(p_account uuid)
returns text
language sql security definer set search_path = '' as $$
  select s.decrypted_secret
  from public.connected_email_accounts c
  join vault.decrypted_secrets s on s.id = c.vault_secret_id
  where c.connected_account_id = p_account;
$$;

create or replace function public.delete_oauth_token(p_account uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  select vault_secret_id into sid from public.connected_email_accounts where connected_account_id = p_account;
  delete from public.connected_email_accounts where connected_account_id = p_account;
  if sid is not null then
    delete from vault.secrets where id = sid;
  end if;
end;
$$;

revoke execute on function public.store_oauth_token(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.read_oauth_token(uuid) from public, anon, authenticated;
revoke execute on function public.delete_oauth_token(uuid) from public, anon, authenticated;
grant execute on function public.store_oauth_token(uuid, uuid, text, text) to service_role;
grant execute on function public.read_oauth_token(uuid) to service_role;
grant execute on function public.delete_oauth_token(uuid) to service_role;

-- Server-only helpers from earlier migrations (execute was revoked from public).
grant execute on function public.consume_rate_limit(uuid, text, int, interval) to service_role;
grant execute on function public.ai_calls_today(uuid, text) to service_role;
grant execute on function public.run_retention() to service_role;
grant execute on function public.invoke_edge_function(text, jsonb) to service_role;

-- Assistant tools for signed-in users.
grant execute on function public.fn_spend_summary(date, date) to authenticated;
grant execute on function public.fn_pending_bills(int) to authenticated;
grant execute on function public.fn_next_emis() to authenticated;
grant execute on function public.fn_expiring_policies(int) to authenticated;
grant execute on function public.fn_subscription_totals() to authenticated;
grant execute on function public.fn_bank_wise(date, date) to authenticated;
grant execute on function public.fn_bill_history(text, int) to authenticated;
grant execute on function public.fn_find_refunds(int) to authenticated;
