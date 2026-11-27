-- Nexora · 0003 · Row Level Security
-- Every table in `public` has RLS enabled. Owner policies use (select auth.uid()) so it
-- is evaluated once per statement. A CI test (supabase/tests/rls.test.sql) fails if any
-- public table has RLS disabled.

alter table public.profiles enable row level security;
create policy profiles_select on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy profiles_update on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Standard owner CRUD for user-owned tables.
do $$
declare t text;
begin
  foreach t in array array[
    'user_settings', 'connected_accounts', 'messages', 'otp_codes', 'bank_accounts', 'transactions',
    'bills', 'bill_payments', 'insurance_policies', 'documents', 'policy_documents', 'loans', 'emi_payments',
    'subscriptions', 'expenses', 'budgets', 'savings_goals', 'reminders', 'notifications', 'device_tokens',
    'automation_rules'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete', t);
  end loop;
end $$;

-- consents: users read and add their own; they may set revoked_at but never edit history otherwise.
alter table public.consents enable row level security;
create policy consents_select on public.consents for select to authenticated using ((select auth.uid()) = user_id);
create policy consents_insert on public.consents for insert to authenticated with check ((select auth.uid()) = user_id);
create policy consents_revoke on public.consents for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke update on public.consents from authenticated;
grant update (revoked_at) on public.consents to authenticated;

-- Reference data: readable by any signed-in user; system rows are read-only.
alter table public.message_categories enable row level security;
create policy message_categories_read on public.message_categories for select to authenticated using (true);

alter table public.transaction_categories enable row level security;
create policy tc_select on public.transaction_categories for select to authenticated using (user_id is null or (select auth.uid()) = user_id);
create policy tc_insert on public.transaction_categories for insert to authenticated with check ((select auth.uid()) = user_id);
create policy tc_update on public.transaction_categories for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy tc_delete on public.transaction_categories for delete to authenticated using ((select auth.uid()) = user_id);

-- Server-only tables: RLS on, no client policies, so anon/authenticated see nothing.
alter table public.connected_email_accounts enable row level security;
alter table public.oauth_states enable row level security;
alter table public.ai_task_config enable row level security;
alter table public.rate_limits enable row level security;
alter table public.audit_logs enable row level security;
alter table public.ai_processing_logs enable row level security;

-- Users may read their own AI usage and audit trail (transparency), never write it.
create policy ai_logs_select on public.ai_processing_logs for select to authenticated using ((select auth.uid()) = user_id);
create policy audit_select on public.audit_logs for select to authenticated using ((select auth.uid()) = user_id);

-- Anonymous users get nothing from any table.
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- Realtime publication for tables background jobs write to.
alter publication supabase_realtime add table public.messages, public.transactions, public.bills, public.bill_payments, public.otp_codes, public.notifications;
