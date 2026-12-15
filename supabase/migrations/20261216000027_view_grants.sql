-- Nexora · 0027 · Let signed-in users read the reporting views again
--
-- On the hosted project, `authenticated` had lost SELECT on these three views (the change was
-- made outside migrations). The AI assistant's tools fn_spend_summary, fn_pending_bills,
-- fn_bank_wise and fn_find_refunds run as the caller and read them, so they failed with
-- "permission denied". Found by supabase/tests/rls.test.sql.
--
-- Safe: every view is security_invoker, so the row level security of the underlying tables
-- (transactions, bills, bill_payments) still applies and each user sees only their own rows.

grant select on public.v_bill_status, public.v_countable_transactions, public.v_monthly_summary to authenticated;
