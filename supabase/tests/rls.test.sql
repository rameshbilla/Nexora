-- RLS cross-user tests (pgTAP). Run with: supabase test db
-- Two synthetic users; user B must never read, change or attach to user A's data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- Every public table has RLS enabled.
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0,
  'every public table has RLS enabled'
);

-- Synthetic users
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-4111-8111-111111111111', 'a@test.invalid', '{"full_name":"Test A"}'),
  ('22222222-2222-4222-8222-222222222222', 'b@test.invalid', '{"full_name":"Test B"}');

-- Act as user A and create data.
set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set local request.jwt.claim.role = 'authenticated';

insert into public.bank_accounts (id, bank_name, account_type, last4) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Test Bank', 'savings', '1111');
insert into public.bills (id, provider, bill_type, expected_amount, due_date) values ('aaaaaaaa-0000-4000-8000-000000000002', 'Test Power', 'electricity', 100000, current_date + 5);
insert into public.transactions (id, bank_account_id, direction, amount, txn_at, source, dedupe_key)
  values ('aaaaaaaa-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'debit', 100000, now(), 'manual', 'a-1');
insert into public.otp_codes (channel, sender, code, received_at, expires_at) values ('sms', 'Bank', '123456', now(), now() + interval '48 hours');

select is((select count(*)::int from public.bills), 1, 'A sees own bill');
select is((select user_id from public.bills limit 1), '11111111-1111-4111-8111-111111111111'::uuid, 'user_id defaults to auth.uid()');

-- Server-only tables are invisible.
-- Either no table privilege at all (hosted project) or RLS hides every row: both keep tokens out of reach.
select case when has_table_privilege('authenticated', 'public.connected_email_accounts', 'select')
  then is_empty($$ select 1 from public.connected_email_accounts $$, 'A cannot read token table')
  else pass('A cannot read token table') end;
select case when has_table_privilege('authenticated', 'public.rate_limits', 'select')
  then is_empty($$ select 1 from public.rate_limits $$, 'A cannot read rate limits')
  else pass('A cannot read rate limits') end;

-- Plan cannot be self-upgraded.
update public.profiles set plan = 'premium' where id = '11111111-1111-4111-8111-111111111111';
select is((select plan from public.profiles where id = '11111111-1111-4111-8111-111111111111'), 'free', 'plan cannot be changed by the user');

-- AI suggestion cannot be stored as a confirmed payment.
select throws_ok(
  $$ insert into public.bill_payments (bill_id, paid_amount, paid_at, match_method, confirmed) values ('aaaaaaaa-0000-4000-8000-000000000002', 100000, now(), 'ai_suggested', true) $$,
  '23514', null, 'ai_suggested payments cannot be confirmed'
);

-- Switch to user B.
set local request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';

select is((select count(*)::int from public.bills), 0, 'B cannot see A bills');
select is((select count(*)::int from public.transactions), 0, 'B cannot see A transactions');
select is((select count(*)::int from public.bank_accounts), 0, 'B cannot see A accounts');
select is((select count(*)::int from public.otp_codes), 0, 'B cannot see A OTPs');
select is((select count(*)::int from public.profiles), 1, 'B sees only own profile');

update public.bills set expected_amount = 1 where id = 'aaaaaaaa-0000-4000-8000-000000000002';
delete from public.transactions where id = 'aaaaaaaa-0000-4000-8000-000000000003';

-- B cannot insert rows owned by A.
select throws_ok(
  $$ insert into public.bills (user_id, provider, bill_type, expected_amount, due_date) values ('11111111-1111-4111-8111-111111111111', 'X', 'other', 1, current_date) $$,
  '42501', null, 'B cannot insert as A'
);

-- B cannot attach a payment to A's bill or a transaction to A's account.
select throws_ok(
  $$ insert into public.bill_payments (bill_id, paid_amount, paid_at, match_method, confirmed) values ('aaaaaaaa-0000-4000-8000-000000000002', 1, now(), 'user', true) $$,
  '42501', null, 'B cannot pay A bill'
);
select throws_ok(
  $$ insert into public.transactions (bank_account_id, direction, amount, txn_at, source, dedupe_key) values ('aaaaaaaa-0000-4000-8000-000000000001', 'debit', 1, now(), 'manual', 'b-1') $$,
  '42501', null, 'B cannot use A bank account'
);

-- Assistant tools return only B's (empty) data.
select is((select count(*)::int from public.fn_pending_bills(60)), 0, 'fn_pending_bills respects RLS');
select is((select income from public.fn_spend_summary(current_date - 30, current_date)), 0::bigint, 'fn_spend_summary respects RLS');

-- Back to A: B's update and delete had no effect.
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select is((select expected_amount from public.bills where id = 'aaaaaaaa-0000-4000-8000-000000000002'), 100000::bigint, 'B update did not change A bill');
select is((select count(*)::int from public.transactions), 1, 'B delete did not remove A transaction');

-- Anonymous gets nothing.
reset role;
set local role anon;
select throws_ok($$ select count(*) from public.bills $$, '42501', null, 'anon has no table access');

select * from finish();
rollback;
