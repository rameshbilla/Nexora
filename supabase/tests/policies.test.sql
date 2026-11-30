-- Full policy / loan numbers, derived last 4, and transaction links (pgTAP).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values
  ('a1111111-1111-4111-8111-111111111111', 'pa@test.invalid'),
  ('b2222222-2222-4222-8222-222222222222', 'pb@test.invalid');

set local role authenticated;
set local request.jwt.claim.sub = 'a1111111-1111-4111-8111-111111111111';

insert into public.insurance_policies (id, insurer, policy_type, plan_name, policy_number, sum_insured, premium, premium_frequency)
values ('c0000000-0000-4000-8000-000000000001', 'LIC', 'lic', 'Jeevan Anand', ' 9152 3487 56 ', 50000000, 2400000, 'yearly');
select is((select policy_no_last4 from public.insurance_policies where id = 'c0000000-0000-4000-8000-000000000001'), '8756', 'last 4 derived from the full policy number');
select is((select policy_number from public.insurance_policies where id = 'c0000000-0000-4000-8000-000000000001'), '9152 3487 56', 'full number stored (trimmed)');

update public.insurance_policies set policy_number = 'P/211113/01/2025/00AB12' where id = 'c0000000-0000-4000-8000-000000000001';
select is((select policy_no_last4 from public.insurance_policies where id = 'c0000000-0000-4000-8000-000000000001'), 'AB12', 'letters are allowed in the last 4');

insert into public.loans (id, lender, loan_type, account_number, principal, interest_rate_bps, emi_amount, emi_day, tenure_months, start_date, outstanding)
values ('d0000000-0000-4000-8000-000000000001', 'HDFC Bank', 'home', '601234567890123', 500000000, 850, 4300000, 5, 240, current_date - 400, 480000000);
select is((select account_last4 from public.loans where id = 'd0000000-0000-4000-8000-000000000001'), '0123', 'loan last 4 derived');

insert into public.transactions (id, direction, amount, txn_at, source, dedupe_key, linked_policy_id)
values ('e0000000-0000-4000-8000-000000000001', 'debit', 2400000, now(), 'manual', 'p-1', 'c0000000-0000-4000-8000-000000000001');
select is((select linked_policy_id from public.transactions where id = 'e0000000-0000-4000-8000-000000000001'), 'c0000000-0000-4000-8000-000000000001'::uuid, 'payment linked to own policy');
select throws_ok($$ update public.transactions set linked_loan_id = 'd0000000-0000-4000-8000-000000000001' where id = 'e0000000-0000-4000-8000-000000000001' $$, '23514', null, 'a payment links to one policy or loan, not both');

-- User B cannot link their transaction to A's policy.
set local request.jwt.claim.sub = 'b2222222-2222-4222-8222-222222222222';
select throws_ok($$ insert into public.transactions (direction, amount, txn_at, source, dedupe_key, linked_policy_id) values ('debit', 100, now(), 'manual', 'b-1', 'c0000000-0000-4000-8000-000000000001') $$,
  '42501', null, 'cannot link to another user''s policy');
select is((select count(*)::int from public.insurance_policies), 0, 'other user sees no policies');

select * from finish();
rollback;
