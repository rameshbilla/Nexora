-- Nexora · 0012 · Debit cards, and realtime for calendar sources
--
-- 1. bank_accounts.account_type gains 'debit_card' (Cards screen has Credit / Debit tabs).
--    As with credit cards, only the last 4 digits are stored here; card number, CVV and PINs
--    stay in the on-device vault and never reach the server.
-- 2. Policies, loans, subscriptions, reminders and accounts publish Realtime changes so the
--    calendar (due dates, renewals, EMIs) updates on every device without a manual refresh.

alter table public.bank_accounts drop constraint if exists bank_accounts_account_type_check;
alter table public.bank_accounts add constraint bank_accounts_account_type_check
  check (account_type in ('savings', 'current', 'credit_card', 'debit_card', 'wallet', 'cash'));

do $$
declare t text;
begin
  foreach t in array array['insurance_policies', 'loans', 'subscriptions', 'reminders', 'bank_accounts'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
