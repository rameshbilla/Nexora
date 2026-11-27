-- Nexora · 0008 · Explicit table privileges for signed-in users
-- Newer Supabase projects no longer grant table access to `authenticated` by default, so
-- every request from the app failed with "permission denied" (42501) even though RLS
-- policies existed. Grants below mirror the RLS policies in 0003 exactly; RLS still decides
-- which rows each user can see. Server-only tables get no grants.

grant usage on schema public to authenticated;

-- profiles: read and update own row (column rules enforced by the profiles_protect trigger).
grant select, update on public.profiles to authenticated;

-- Standard owner CRUD tables.
do $$
declare t text;
begin
  foreach t in array array[
    'user_settings', 'connected_accounts', 'messages', 'otp_codes', 'bank_accounts', 'transactions',
    'bills', 'bill_payments', 'insurance_policies', 'documents', 'policy_documents', 'loans', 'emi_payments',
    'subscriptions', 'expenses', 'budgets', 'savings_goals', 'reminders', 'notifications', 'device_tokens',
    'automation_rules', 'transaction_categories'
  ]
  loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- consents: append-only history; only revoked_at may change.
grant select, insert on public.consents to authenticated;
grant update (revoked_at) on public.consents to authenticated;

-- Read-only for users.
grant select on public.message_categories to authenticated;
grant select on public.ai_processing_logs to authenticated;
grant select on public.audit_logs to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- Users created before the on_auth_user_created trigger existed have no profile row, and
-- every user-owned table references profiles(id). Create the missing rows.
insert into public.profiles (id, full_name, email)
select u.id, coalesce(u.raw_user_meta_data ->> 'full_name', ''), coalesce(u.email, '')
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);
